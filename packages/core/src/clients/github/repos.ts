// Repo + branch + file queries the wizard makes through an installation
// token. Bounded with the same 8s AbortSignal as getInstallation - all
// outbound GitHub calls share the budget so a slow upstream doesn't hang
// the wizard.

import { octokitForInstallation } from "./octokit";

const GITHUB_REQUEST_TIMEOUT_MS = 8_000;

function signal(): AbortSignal {
  return AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS);
}

export type InstallationRepo = {
  id: number;
  fullName: string; // "acme-corp/api"
  name: string;
  private: boolean;
  defaultBranch: string;
};

// Lists repos the installation can access. Paginates via Octokit's
// internal cursor; caps at 200 to keep wizard responses snappy. Tenants
// with >200 repos can still pick by typing the full name (we do not
// implement live filter in the wizard for v1).
export async function listInstallationRepos(
  installationId: number,
): Promise<InstallationRepo[]> {
  const o = octokitForInstallation(installationId);
  const all: InstallationRepo[] = [];
  const iterator = o.paginate.iterator(
    o.apps.listReposAccessibleToInstallation,
    { per_page: 100, request: { signal: signal() } },
  );
  for await (const { data } of iterator) {
    for (const r of data) {
      all.push({
        id: r.id,
        fullName: r.full_name,
        name: r.name,
        private: r.private,
        defaultBranch: r.default_branch,
      });
      if (all.length >= 200) return all;
    }
  }
  return all;
}

export type RepoBranch = {
  name: string;
  protected: boolean;
};

export async function listRepoBranches(
  installationId: number,
  owner: string,
  repo: string,
): Promise<RepoBranch[]> {
  const o = octokitForInstallation(installationId);
  const all: RepoBranch[] = [];
  const iterator = o.paginate.iterator(o.repos.listBranches, {
    owner,
    repo,
    per_page: 100,
    request: { signal: signal() },
  });
  for await (const { data } of iterator) {
    for (const b of data) {
      all.push({ name: b.name, protected: b.protected });
      if (all.length >= 200) return all;
    }
  }
  return all;
}

// Resolve a branch's HEAD commit SHA. Used by the deploy route when a
// "Deploy" click arrives without an explicit commit (the orchestrator
// needs a concrete SHA to give BuildKit). 404 means the branch is gone;
// the caller surfaces that as a 409.
export async function getBranchHeadSha(
  installationId: number,
  owner: string,
  repo: string,
  branch: string,
): Promise<string> {
  const o = octokitForInstallation(installationId);
  const { data } = await o.repos.getBranch({
    owner,
    repo,
    branch,
    request: { signal: signal() },
  });
  return data.commit.sha;
}

export type RepoTreeEntry = {
  path: string;
  type: "tree" | "blob";
};

export type RepoTree = {
  entries: RepoTreeEntry[];
  truncated: boolean;
};

// Recursive tree at a ref. Used by the create-service wizard's Root
// Directory / Dockerfile pickers. GitHub truncates at ~100k entries or
// ~7MB; we surface the flag so the UI can warn instead of silently
// missing paths.
export async function listRepoTree(
  installationId: number,
  owner: string,
  repo: string,
  ref: string,
): Promise<RepoTree> {
  const o = octokitForInstallation(installationId);
  const { data } = await o.git.getTree({
    owner,
    repo,
    tree_sha: ref,
    recursive: "true",
    request: { signal: signal() },
  });
  const entries: RepoTreeEntry[] = [];
  for (const e of data.tree) {
    if (!e.path) continue;
    if (e.type !== "tree" && e.type !== "blob") continue;
    entries.push({ path: e.path, type: e.type });
  }
  return { entries, truncated: data.truncated ?? false };
}

export type RepoBlob = {
  path: string;
  size: number;
  // null when no inline content is available: the path is a directory /
  // submodule, or the file exceeds the contents API's 1MB inline cap (see
  // isBlobTooLargeError). Callers treat null as "present but not decodable".
  base64: string | null;
};

// GitHub's contents API only inlines base64 for files up to 1MB with the
// default (JSON) media type. Between 1MB and 100MB it responds 403 with a
// "too large" message ("Only the raw or object custom media types are
// supported"); over 100MB it is unsupported. We detect that specific 403 so
// a legitimately large Dockerfile degrades gracefully instead of 500ing the
// wizard probe. https://docs.github.com/en/rest/repos/contents?apiVersion=2022-11-28
function isBlobTooLargeError(err: unknown): boolean {
  return (
    err !== null &&
    typeof err === "object" &&
    "status" in err &&
    err.status === 403 &&
    "message" in err &&
    typeof err.message === "string" &&
    err.message.toLowerCase().includes("too large")
  );
}

// Read one blob at (owner, repo, ref, path). Returns base64:null when the
// file is too large to inline (see isBlobTooLargeError) or the path is not a
// file; callers decide whether to decode, so this stays byte-level and does
// no text/binary sniffing.
export async function getRepoBlob(
  installationId: number,
  owner: string,
  repo: string,
  path: string,
  ref: string,
): Promise<RepoBlob> {
  const o = octokitForInstallation(installationId);
  try {
    const { data } = await o.repos.getContent({
      owner,
      repo,
      path,
      ref,
      request: { signal: signal() },
    });
    if (Array.isArray(data) || data.type !== "file") {
      return { path, size: 0, base64: null };
    }
    return {
      path: data.path,
      size: data.size,
      base64: data.content ? data.content : null,
    };
  } catch (err: unknown) {
    if (isBlobTooLargeError(err)) {
      return { path, size: 0, base64: null };
    }
    throw err;
  }
}

// Probe for a file at (owner, repo, ref, path). Returns true if present.
// Used by the wizard to detect a Dockerfile before letting the user
// proceed. We use the contents API (HEAD-style would require a custom
// fetch; the Octokit contents endpoint is HEAD-friendly via the request
// path itself - a 404 means absent).
export async function repoFileExists(
  installationId: number,
  owner: string,
  repo: string,
  path: string,
  ref: string,
): Promise<boolean> {
  const o = octokitForInstallation(installationId);
  try {
    await o.repos.getContent({
      owner,
      repo,
      path,
      ref,
      request: { signal: signal() },
    });
    return true;
  } catch (err: unknown) {
    if (
      err !== null &&
      typeof err === "object" &&
      "status" in err &&
      err.status === 404
    ) {
      return false;
    }
    // A file over the 1MB inline cap 403s on the contents API, but it does
    // exist - report present so the wizard doesn't 500 on a large Dockerfile.
    if (isBlobTooLargeError(err)) {
      return true;
    }
    throw err;
  }
}
