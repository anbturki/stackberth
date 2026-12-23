import { config } from "@aliturki/stackberth-common/config";
import {
  CREDENTIAL_AUTH_METHOD,
  CREDENTIAL_STATUS,
  type GithubInstallState,
  type OrgId,
  PROVIDER_KIND,
  type ProviderId,
} from "@aliturki/stackberth-common/schemas";
import { github } from "@aliturki/stackberth-core/clients";
import {
  clustersRepository,
  membersRepository,
  organizationsRepository,
  providerCredentialRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";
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
      exp: Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS,
    });
    const url = new URL(`https://github.com/apps/${slug}/installations/new`);
    url.searchParams.set("state", state);
    return url.toString();
  },

  // Where the callback must finish: session cookies are per tenant host, but
  // GitHub always returns to the one registered callback URL.
  callbackOrigin(state: string): string | undefined {
    const decoded = verifyState<GithubInstallState>(state);
    return decoded ? safeReturnOrigin(decoded.returnOrigin) : undefined;
  },

  // Caller already pulled query params off the request.
  // Returns the persisted row's id, the post-install redirect path, and the
  // origin (the org's tenant console) the caller should redirect back to.
  async persistInstallFromCallback(input: {
    userId: string;
    state: string;
    code: string;
    installationId: number;
    setupAction: string;
  }): Promise<{
    credentialId: string;
    redirectPath: string;
    returnOrigin?: string;
  }> {
    const decoded = verifyState<GithubInstallState>(input.state);
    if (!decoded) throw new BadRequestError("invalid state");
    if (decoded.exp < Math.floor(Date.now() / 1000)) {
      throw new BadRequestError("state expired");
    }
    // Without this, a link started by one user and finished by another would
    // attach the second user's repositories to the first user's workspace.
    if (decoded.userId !== input.userId) {
      throw new ForbiddenError("error.github_install_wrong_user");
    }
    if (!(await membersRepository.isMember(input.userId, decoded.orgId))) {
      throw new ForbiddenError("error.github_install_not_member");
    }
    const covers = await github.userCoversInstallation({
      code: input.code,
      installationId: input.installationId,
    });
    if (!covers) {
      throw new ForbiddenError("error.github_install_not_owner");
    }

    const orgId = decoded.orgId as OrgId;
    const installation = await github.getInstallation(input.installationId);

    // Dedupe: if this org already has this installation persisted, just
    // touch lastUsedAt + flip status back to ok (handles re-install of a
    // previously-revoked App).
    const existing =
      await providerCredentialRepository.findByGithubInstallationId(
        orgId,
        input.installationId,
      );
    if (existing) {
      await providerCredentialRepository.updateStatus(
        existing.id,
        orgId,
        CREDENTIAL_STATUS.OK,
      );
      await providerCredentialRepository.touchLastUsed(existing.id);
      return {
        credentialId: existing.id,
        redirectPath: redirectFor(decoded),
        returnOrigin: safeReturnOrigin(decoded.returnOrigin),
      };
    }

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

    return {
      credentialId: row.id,
      redirectPath: redirectFor(decoded),
      returnOrigin: safeReturnOrigin(decoded.returnOrigin),
    };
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
