// Thin wrappers around the GitHub Commit Status + Deployments APIs used
// by stackberth to report serviceDeploy lifecycle back to the tenant's repo.
// All calls run through an installation-scoped Octokit, bounded by an
// 8s timeout so a slow api.github.com cannot stall a deploy.
//
// Status semantics:
// - Commit Status keyed by context "stackberth/deploy": GitHub keeps the
//   latest per context, so re-calls overwrite cleanly.
// - Deployment object: created once per serviceDeploy; subsequent
//   transitions append DeploymentStatus rows on it.

import { octokitForInstallation } from "./octokit";

const GITHUB_REQUEST_TIMEOUT_MS = 8_000;

const COMMIT_STATUS_CONTEXT = "stackberth/deploy";

function splitRepo(fullName: string): { owner: string; repo: string } {
  const slash = fullName.indexOf("/");
  if (slash <= 0 || slash === fullName.length - 1) {
    throw new Error(`invalid repo full name: ${fullName}`);
  }
  return {
    owner: fullName.slice(0, slash),
    repo: fullName.slice(slash + 1),
  };
}

export type CommitStatusState = "pending" | "success" | "failure" | "error";

export async function createCommitStatus(
  installationId: number,
  repoFullName: string,
  sha: string,
  input: {
    state: CommitStatusState;
    targetUrl?: string;
    description: string;
  },
): Promise<void> {
  const o = octokitForInstallation(installationId);
  const { owner, repo } = splitRepo(repoFullName);
  await o.repos.createCommitStatus({
    owner,
    repo,
    sha,
    state: input.state,
    target_url: input.targetUrl,
    description: input.description.slice(0, 140),
    context: COMMIT_STATUS_CONTEXT,
    request: { signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS) },
  });
}

export async function createDeployment(
  installationId: number,
  repoFullName: string,
  sha: string,
  input: {
    environment: string;
    description?: string;
  },
): Promise<{ deploymentId: number }> {
  const o = octokitForInstallation(installationId);
  const { owner, repo } = splitRepo(repoFullName);
  const { data } = await o.repos.createDeployment({
    owner,
    repo,
    ref: sha,
    environment: input.environment,
    auto_merge: false,
    required_contexts: [],
    description: input.description?.slice(0, 140),
    request: { signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS) },
  });
  if (!("id" in data) || typeof data.id !== "number") {
    // GitHub returns 202 + a Merged Branch Response when the ref is
    // behind the base. We requested auto_merge=false to avoid that, but
    // guard regardless so the caller doesn't try to use a non-id.
    throw new Error("createDeployment returned non-deployment payload");
  }
  return { deploymentId: data.id };
}

export type DeploymentStatusState =
  "queued" | "in_progress" | "success" | "failure" | "error" | "inactive";

export async function createDeploymentStatus(
  installationId: number,
  repoFullName: string,
  deploymentId: number,
  input: {
    state: DeploymentStatusState;
    logUrl?: string;
    environmentUrl?: string;
    description?: string;
  },
): Promise<void> {
  const o = octokitForInstallation(installationId);
  const { owner, repo } = splitRepo(repoFullName);
  await o.repos.createDeploymentStatus({
    owner,
    repo,
    deployment_id: deploymentId,
    state: input.state,
    log_url: input.logUrl,
    environment_url: input.environmentUrl,
    description: input.description?.slice(0, 140),
    request: { signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS) },
  });
}
