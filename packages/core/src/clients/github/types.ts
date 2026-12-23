// Minimal typed shapes for the GitHub App install + repo metadata that the
// console persists. Not exhaustive: only what is read here.
//
// See https://docs.github.com/en/rest/apps/apps#get-an-installation-for-the-authenticated-app

export type InstallationAccount = {
  id: number;
  login: string;
  type: "User" | "Organization";
};

export type AppInstallation = {
  id: number;
  account: InstallationAccount;
  repositorySelection: "all" | "selected";
};

export class GithubAppMisconfiguredError extends Error {
  constructor(missing: string[]) {
    super(`GitHub App is not configured: missing ${missing.join(", ")}`);
    this.name = "GithubAppMisconfiguredError";
  }
}

export class GithubCodeRejectedError extends Error {
  constructor() {
    super("GitHub did not accept the authorization code");
    this.name = "GithubCodeRejectedError";
  }
}
