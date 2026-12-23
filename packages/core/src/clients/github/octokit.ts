import { createAppAuth } from "@octokit/auth-app";
import { RequestError } from "@octokit/request-error";
import { Octokit } from "@octokit/rest";
import { pickConfig } from "stackberth-common/config";
import {
  type AppInstallation,
  GithubAppMisconfiguredError,
  GithubCodeRejectedError,
} from "./types";

const config = pickConfig([
  "GITHUB_APP_ID",
  "GITHUB_APP_PRIVATE_KEY_BASE64",
  "GITHUB_APP_CLIENT_ID",
  "GITHUB_APP_CLIENT_SECRET",
]);

// @octokit/auth-app handles JWT issuance + installation-token caching
// (via its bundled toad-cache). One strategy per process is enough.
// https://github.com/octokit/auth-app.js

function requireAppConfig(): {
  appId: string;
  privateKey: string;
  clientId?: string;
  clientSecret?: string;
} {
  const missing: string[] = [];
  if (!config.GITHUB_APP_ID) missing.push("GITHUB_APP_ID");
  if (!config.GITHUB_APP_PRIVATE_KEY_BASE64) {
    missing.push("GITHUB_APP_PRIVATE_KEY_BASE64");
  }
  if (missing.length > 0) throw new GithubAppMisconfiguredError(missing);
  // PEM is stored base64-encoded to avoid multi-line escape pain in env
  // vars. Decode once per process via the
  // cached strategy in appOctokit().
  const privateKey = Buffer.from(
    config.GITHUB_APP_PRIVATE_KEY_BASE64 as string,
    "base64",
  ).toString("utf8");
  return {
    appId: config.GITHUB_APP_ID as string,
    privateKey,
    clientId: config.GITHUB_APP_CLIENT_ID,
    clientSecret: config.GITHUB_APP_CLIENT_SECRET,
  };
}

let appOctokitCache: Octokit | null = null;

// App-level Octokit: signed with the App JWT. Used to fetch installation
// metadata + exchange the OAuth code. Does NOT have repo-level access.
export function appOctokit(): Octokit {
  if (appOctokitCache) return appOctokitCache;
  const { appId, privateKey, clientId, clientSecret } = requireAppConfig();
  appOctokitCache = new Octokit({
    authStrategy: createAppAuth,
    auth: { appId, privateKey, clientId, clientSecret },
  });
  return appOctokitCache;
}

// Installation-scoped Octokit. The auth strategy issues a fresh 1h token
// per call internally with toad-cache; we don't need to cache the Octokit
// instance per installation either - construction is cheap and the token
// cache is shared via the strategy's keyed cache.
export function octokitForInstallation(installationId: number): Octokit {
  const { appId, privateKey, clientId, clientSecret } = requireAppConfig();
  return new Octokit({
    authStrategy: createAppAuth,
    auth: { appId, privateKey, installationId, clientId, clientSecret },
  });
}

const REPOS_PER_PAGE = 100;

// Octokit's own error holds the request body, and with it the client secret,
// so it must never reach a log.
async function exchangeCode(code: string): Promise<string> {
  try {
    const auth = (await appOctokit().auth({ type: "oauth-user", code })) as {
      token: string;
    };
    return auth.token;
  } catch (err) {
    if (err instanceof RequestError && err.status === 400) {
      throw new GithubCodeRejectedError();
    }
    throw new Error("GitHub authorization code exchange failed");
  }
}

// True when the GitHub user who completed the install administers every
// repository the installation covers. An installation id alone proves nothing:
// ids are guessable, and the App key can read any of them.
export async function userCoversInstallation(input: {
  code: string;
  installationId: number;
}): Promise<boolean> {
  const { clientId, clientSecret } = requireAppConfig();
  if (!clientId || !clientSecret) {
    throw new GithubAppMisconfiguredError([
      "GITHUB_APP_CLIENT_ID",
      "GITHUB_APP_CLIENT_SECRET",
    ]);
  }
  const token = await exchangeCode(input.code);
  const request = () => ({
    signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS),
  });
  const asUser = new Octokit({ auth: token });
  try {
    const all = await octokitForInstallation(
      input.installationId,
    ).apps.listReposAccessibleToInstallation({
      per_page: 1,
      request: request(),
    });
    const coveredCount = all.data.total_count;
    let administered = 0;
    for (let page = 1; administered < coveredCount; page++) {
      const { data } =
        await asUser.apps.listInstallationReposForAuthenticatedUser({
          installation_id: input.installationId,
          per_page: REPOS_PER_PAGE,
          page,
          request: request(),
        });
      const { repositories } = data;
      if (repositories.length === 0) return false;
      if (!repositories.every((repo) => repo.permissions?.admin)) return false;
      administered += repositories.length;
    }
    return coveredCount > 0;
  } catch (err) {
    if (err instanceof RequestError && [403, 404].includes(err.status)) {
      return false;
    }
    throw err;
  }
}

// Octokit default fetch has no timeout. If api.github.com is slow, the
// public install callback hangs the user's browser. Cap at 8s.
const GITHUB_REQUEST_TIMEOUT_MS = 8_000;

// Fetch installation metadata via the App JWT. Used by the install callback
// to populate accountLogin/accountType/accountId/repoSelection.
export async function getInstallation(
  installationId: number,
): Promise<AppInstallation> {
  const o = appOctokit();
  const { data } = await o.apps.getInstallation({
    installation_id: installationId,
    request: { signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS) },
  });
  // The account field is the User or Organization that owns the install.
  // GitHub's types use `SimpleUser | Enterprise | null`; we only care about
  // the User/Org case (Enterprise installs are not supported).
  if (!data.account || !("login" in data.account)) {
    throw new Error(
      `installation ${installationId} has no account (Enterprise install?)`,
    );
  }
  const account = data.account as {
    id: number;
    login: string;
    type: "User" | "Organization";
  };
  return {
    id: data.id,
    account: {
      id: account.id,
      login: account.login,
      type: account.type,
    },
    repositorySelection: data.repository_selection as "all" | "selected",
  };
}
