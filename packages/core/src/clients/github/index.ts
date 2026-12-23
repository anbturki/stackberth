// GitHub App + installation auth. Used by:
// - apps/api/src/services/github.service.ts (install callback persistence)
// - webhook, build and push-autodeploy flows
//
// Construction throws GithubAppMisconfiguredError if GITHUB_APP_ID or
// GITHUB_APP_PRIVATE_KEY env vars are missing. Routes translate that
// to 503 at the boundary.

export {
  appOctokit,
  getInstallation,
  octokitForInstallation,
  userCoversInstallation,
} from "./octokit";
export {
  getBranchHeadSha,
  getRepoBlob,
  type InstallationRepo,
  listInstallationRepos,
  listRepoBranches,
  listRepoTree,
  type RepoBlob,
  type RepoBranch,
  type RepoTree,
  type RepoTreeEntry,
  repoFileExists,
} from "./repos";
export {
  type CommitStatusState,
  createCommitStatus,
  createDeployment,
  createDeploymentStatus,
  type DeploymentStatusState,
} from "./status";
export * from "./types";
