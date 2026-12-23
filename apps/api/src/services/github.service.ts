import {
  clustersRepository,
  membersRepository,
  organizationsRepository,
  providerCredentialRepository,
  tenantsRepository,
  usersRepository,
} from "@stackberth/db";
import { config } from "stackberth-common/config";
import {
  GITHUB_CONNECT_PATH,
  GITHUB_CONNECT_PROBLEM,
  type GithubConnectProblem,
} from "stackberth-common/constants";
import {
  CREDENTIAL_AUTH_METHOD,
  CREDENTIAL_STATUS,
  GITHUB_INSTALL_REQUEST_KIND,
  type GithubInstallRequest,
  type GithubInstallState,
  githubInstallRequestSchema,
  githubInstallStateSchema,
  type OrgId,
  PROVIDER_KIND,
  type ProviderId,
} from "stackberth-common/schemas";
import { github } from "stackberth-core/clients";
import { parseExposePort } from "../lib/dockerfile-expose";
import {
  BadRequestError,
  ForbiddenError,
  InternalError,
  NotFoundError,
} from "../lib/errors";
import { newNonce, signState, verifyState } from "../lib/signed-state";
import { tenantConsoleOrigin } from "./tenant.service";

const STATE_TTL_SECONDS = 5 * 60;
const NOT_OWNER_CODE = "error.github_install_not_owner";
const CALLBACK_COMPLETE_PATH = "/api/integrations/github/callback/complete";

type InstallCallback = {
  state: string;
  code: string;
  installationId: number;
};

export type PendingGithubInstall = {
  accountLogin: string;
  workspaceName: string;
  requestedBy: string;
  returnHost: string;
};

function requireSlug(): string {
  if (!config.GITHUB_APP_SLUG) {
    throw new InternalError(
      "GITHUB_APP_SLUG not configured; cannot build install URL",
    );
  }
  return config.GITHUB_APP_SLUG;
}

export const githubService = {
  async getInstallUrl(
    orgId: OrgId,
    userId: string,
    opts: { clusterId?: string; redirectPath?: string } = {},
  ): Promise<string> {
    const slug = requireSlug();
    if (opts.clusterId) {
      const cluster = await clustersRepository.getById(opts.clusterId, orgId);
      if (!cluster) throw new NotFoundError("Cluster");
    }
    const state = signState<GithubInstallState>({
      orgId,
      userId,
      clusterId: opts.clusterId,
      redirectPath: safeRedirectPath(opts.redirectPath),
      returnOrigin: await resolveReturnOrigin(orgId),
      nonce: newNonce(),
      exp: secondsFromNow(STATE_TTL_SECONDS),
    });
    const url = new URL(`https://github.com/apps/${slug}/installations/new`);
    url.searchParams.set("state", state);
    return url.toString();
  },

  // Where GitHub's redirect continues. The code in it can connect the
  // installer's repositories, so it never leaves the platform's own origin: a
  // workspace on another domain could read it and use it as its own.
  async continueCallback(
    input: InstallCallback & { search: string },
  ): Promise<string> {
    const platform = platformOrigin();
    const state = openInstallState(input.state);
    if (returnOriginOf(state) === platform) {
      return `${platform}${CALLBACK_COMPLETE_PATH}${input.search}`;
    }
    await assertAdministersInstallation(input);
    const installation = await github.getInstallation(input.installationId);
    const request = signState<GithubInstallRequest>({
      kind: GITHUB_INSTALL_REQUEST_KIND,
      state,
      installationId: input.installationId,
      accountLogin: installation.account.login,
      exp: secondsFromNow(STATE_TTL_SECONDS),
    });
    return `${platform}${GITHUB_CONNECT_PATH}?${new URLSearchParams({ request })}`;
  },

  // GitHub sends a browser here, so a refusal the person can act on becomes a
  // page instead of an error body.
  problemPage(err: unknown): string | null {
    const problem = connectProblem(err);
    if (!problem) return null;
    return `${platformOrigin()}${GITHUB_CONNECT_PATH}?${new URLSearchParams({ problem })}`;
  },

  async getPendingInstall(token: string): Promise<PendingGithubInstall> {
    const { state, accountLogin } = openInstallRequest(token);
    const [workspace, requester] = await Promise.all([
      organizationsRepository.getById(state.orgId),
      usersRepository.getById(state.userId),
    ]);
    if (!workspace || !requester) throw new NotFoundError("Install request");
    return {
      accountLogin,
      workspaceName: workspace.name,
      requestedBy: requester.email,
      returnHost: new URL(returnOriginOf(state)).host,
    };
  },

  // The signed request is the proof here: only the browser GitHub sent back
  // holds it, and that person may have no account on this origin.
  async confirmInstall(token: string): Promise<{ url: string }> {
    const { state, installationId } = openInstallRequest(token);
    await assertStillMember(state);
    await saveInstallation(state, installationId);
    return { url: `${returnOriginOf(state)}${redirectFor(state)}` };
  },

  async completeInstall(
    input: InstallCallback & { userId: string },
  ): Promise<string> {
    const state = openInstallState(input.state);
    // Without this, a link started by one user and finished by another would
    // attach the second user's repositories to the first user's workspace.
    if (state.userId !== input.userId) {
      throw new ForbiddenError("error.github_install_wrong_user");
    }
    await assertStillMember(state);
    await assertAdministersInstallation(input);
    await saveInstallation(state, input.installationId);
    return `${returnOriginOf(state)}${redirectFor(state)}`;
  },

  listForOrg(orgId: OrgId) {
    return providerCredentialRepository.listGithubInstallationsByOrg(orgId);
  },

  async softRevoke(orgId: OrgId, id: string): Promise<void> {
    const existing = await providerCredentialRepository.getById(id, orgId);
    if (!existing) throw new NotFoundError("Installation");
    if (
      existing.kind !== PROVIDER_KIND.GITHUB ||
      existing.authMethod !== CREDENTIAL_AUTH_METHOD.GITHUB_APP_INSTALLATION
    ) {
      throw new BadRequestError("credential is not a GitHub App installation");
    }
    await providerCredentialRepository.updateStatus(
      id,
      orgId,
      CREDENTIAL_STATUS.REVOKED,
    );
  },

  listAllAcrossOrgs() {
    return providerCredentialRepository.listAllGithubInstallationsWithOrg();
  },

  // Wizard helper: resolve a credential row id (the public stable id) to
  // the GitHub-side numeric installation_id, gated by org ownership. URLs
  // expose only the credential id; the installation_id stays internal so
  // it's never leaked over the wire.
  async resolveInstallationId(orgId: OrgId, id: string): Promise<number> {
    const row = await providerCredentialRepository.getById(
      id as ProviderId,
      orgId,
    );
    if (!row) throw new NotFoundError("Installation");
    if (
      row.kind !== PROVIDER_KIND.GITHUB ||
      row.authMethod !== CREDENTIAL_AUTH_METHOD.GITHUB_APP_INSTALLATION
    ) {
      throw new BadRequestError("credential is not a GitHub App installation");
    }
    if (row.status !== CREDENTIAL_STATUS.OK) {
      throw new BadRequestError(
        `installation is ${row.status}; reconnect to use it`,
      );
    }
    const payload = await providerCredentialRepository.getDecryptedPayload(
      id as ProviderId,
      orgId,
    );
    if (!payload || payload.kind !== "github-app-installation") {
      throw new InternalError("credential payload is missing or corrupt");
    }
    return payload.installationId;
  },

  // The image's own declared port, read from the Dockerfile's EXPOSE. null when
  // the file is absent, too large to inline, or only exposes a build arg
  // (EXPOSE ${PORT}) - the caller decides what to do with "unknown".
  //
  // Shared by the create wizard's probe endpoint and serviceService.create so
  // both see the same port; the wizard pre-fills a form field with it, create
  // uses it when the caller supplied none.
  async detectExposePort(input: {
    installationId: number;
    owner: string;
    repo: string;
    path: string;
    ref: string;
  }): Promise<number | null> {
    const blob = await github.getRepoBlob(
      input.installationId,
      input.owner,
      input.repo,
      input.path,
      input.ref,
    );
    if (!blob.base64) return null;
    return parseExposePort(Buffer.from(blob.base64, "base64").toString("utf8"));
  },
};

function secondsFromNow(seconds: number): number {
  return Math.floor(Date.now() / 1000) + seconds;
}

function platformOrigin(): string {
  return new URL(config.STACKBERTH_PUBLIC_ORIGIN ?? "http://localhost:3600")
    .origin;
}

function returnOriginOf(state: GithubInstallState): string {
  return safeReturnOrigin(state.returnOrigin) ?? platformOrigin();
}

function openInstallState(token: string): GithubInstallState {
  const parsed = githubInstallStateSchema.safeParse(verifyState(token));
  if (!parsed.success) throw new BadRequestError("invalid state");
  if (parsed.data.exp < secondsFromNow(0)) {
    throw new BadRequestError("state expired");
  }
  return parsed.data;
}

function openInstallRequest(token: string): GithubInstallRequest {
  const parsed = githubInstallRequestSchema.safeParse(verifyState(token));
  if (!parsed.success || parsed.data.exp < secondsFromNow(0)) {
    throw new NotFoundError("Install request");
  }
  return parsed.data;
}

function connectProblem(err: unknown): GithubConnectProblem | null {
  if (err instanceof github.GithubCodeRejectedError) {
    return GITHUB_CONNECT_PROBLEM.expired;
  }
  if (err instanceof ForbiddenError && err.code === NOT_OWNER_CODE) {
    return GITHUB_CONNECT_PROBLEM.notAdmin;
  }
  return null;
}

async function assertStillMember(state: GithubInstallState): Promise<void> {
  if (!(await membersRepository.isMember(state.userId, state.orgId))) {
    throw new ForbiddenError("error.github_install_not_member");
  }
}

async function assertAdministersInstallation(
  input: InstallCallback,
): Promise<void> {
  const administers = await github.userCoversInstallation({
    code: input.code,
    installationId: input.installationId,
  });
  if (!administers) throw new ForbiddenError(NOT_OWNER_CODE);
}

// Connecting the same installation again restores the existing row, so a
// revoked connection comes back instead of being duplicated.
async function saveInstallation(
  state: GithubInstallState,
  installationId: number,
): Promise<void> {
  const orgId = state.orgId as OrgId;
  const existing =
    await providerCredentialRepository.findByGithubInstallationId(
      orgId,
      installationId,
    );
  if (existing) {
    await providerCredentialRepository.updateStatus(
      existing.id,
      orgId,
      CREDENTIAL_STATUS.OK,
    );
    await providerCredentialRepository.touchLastUsed(existing.id);
    return;
  }

  const installation = await github.getInstallation(installationId);
  const row = await providerCredentialRepository.create({
    orgId,
    kind: PROVIDER_KIND.GITHUB,
    label: `GitHub: ${installation.account.login}`,
    account: installation.account.login,
    authMethod: CREDENTIAL_AUTH_METHOD.GITHUB_APP_INSTALLATION,
    payload: {
      kind: "github-app-installation",
      installationId: installation.id,
      accountLogin: installation.account.login,
      accountType: installation.account.type,
      accountId: installation.account.id,
      repoSelection: installation.repositorySelection,
    },
  });
  // Newly-created rows start "unverified"; we just fetched live metadata,
  // so promote to ok.
  await providerCredentialRepository.updateStatus(
    row.id,
    orgId,
    CREDENTIAL_STATUS.OK,
  );
}

// The console origin of the org's tenant, captured at sign time so the single
// main-domain callback can send the user back to their own tenant. Derived
// server-side from the org -> tenant (never a request header or client value),
// so the value encoded in the signed state can't be an attacker-chosen origin.
// Returns undefined if the org/tenant can't be resolved (callback falls back to
// the main WEB_URL).
async function resolveReturnOrigin(orgId: OrgId): Promise<string | undefined> {
  const org = await organizationsRepository.getById(orgId);
  if (!org) return undefined;
  const tenant = await tenantsRepository.getById(org.tenantId);
  if (!tenant) return undefined;
  return tenantConsoleOrigin(tenant);
}

// Belt-and-suspenders: the origin is HMAC-signed and server-derived, but still
// only accept a well-formed absolute http(s) origin and strip anything past the
// origin (no path/query/hash can ride the redirect base).
function safeReturnOrigin(o: string | undefined): string | undefined {
  if (!o) return undefined;
  let u: URL;
  try {
    u = new URL(o);
  } catch {
    return undefined;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
  return u.origin;
}

function redirectFor(decoded: GithubInstallState): string {
  const safe = safeRedirectPath(decoded.redirectPath);
  if (safe) return appendConnectedFlag(safe);
  if (decoded.clusterId)
    return `/clusters/${decoded.clusterId}?github=connected`;
  return `/?github=connected`;
}

// Only same-origin paths (`/foo`) are allowed. Rejects:
//   - non-`/` prefix (absolute URLs)
//   - `//` (protocol-relative)
//   - any backslash (some normalisers treat `\` as `/`, turning
//     `/\evil.com` into `//evil.com` on the client side)
//   - anything over 512 chars (route-level cap is also 512; double
//     enforce here in case state comes from somewhere bypassing the
//     query schema in the future)
function safeRedirectPath(p: string | undefined): string | undefined {
  if (!p) return undefined;
  if (p.length > 512) return undefined;
  if (!p.startsWith("/")) return undefined;
  if (p.startsWith("//")) return undefined;
  if (p.includes("\\")) return undefined;
  return p;
}

function appendConnectedFlag(path: string): string {
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}github=connected`;
}
