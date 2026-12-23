import { z } from "zod";

// Signed state for the GitHub App install redirect. The /api/github/callback
// endpoint is public (no session header survives the cross-site redirect),
// so the only proof tying a callback hit to the org that initiated it is
// this HMAC'd state blob. 5-min TTL guards against replay.
// `redirectPath` is honored after the callback completes; must start with `/`
// (enforced at use time to keep the schema simple) so it can't redirect off
// our origin. Falls back to `/` when missing.
export const githubInstallStateSchema = z.object({
  orgId: z.string(),
  userId: z.string(),
  clusterId: z.string().optional(),
  redirectPath: z.string().optional(),
  // Console origin (scheme + host) of the org's tenant, captured when the
  // install URL is signed. The App has a single callback URL on the main
  // domain, so the callback reads this to send the user back to their own
  // tenant's console instead of the main one. Derived server-side from the
  // org's tenant (never client input), so it can't be an open redirect.
  returnOrigin: z.string().optional(),
  nonce: z.string(),
  exp: z.number().int().positive(),
});
export type GithubInstallState = z.infer<typeof githubInstallStateSchema>;

export const GITHUB_INSTALL_REQUEST_KIND = "github-install-request";

// Signed once GitHub has confirmed who administers the installation, for
// installs started on another domain than the App's callback. Carries no GitHub
// code, so the person who installed the App can approve the workspace first.
export const githubInstallRequestSchema = z.object({
  kind: z.literal(GITHUB_INSTALL_REQUEST_KIND),
  state: githubInstallStateSchema,
  installationId: z.number().int().positive(),
  accountLogin: z.string(),
  exp: z.number().int().positive(),
});
export type GithubInstallRequest = z.infer<typeof githubInstallRequestSchema>;

// Setup-action values GitHub appends to the callback URL after an install.
// "install" = first install on this account.
// "update"  = user re-ran the install flow to add/remove repos.
// "request" = a non-admin requested the install; an org owner must approve.
export const githubSetupActionSchema = z.enum(["install", "update", "request"]);
export type GithubSetupAction = z.infer<typeof githubSetupActionSchema>;

// Wire shape for `GET /api/clusters/:id/github/install-url`.
export const githubInstallUrlResponseSchema = z.object({
  url: z.string().url(),
});
export type GithubInstallUrlResponse = z.infer<
  typeof githubInstallUrlResponseSchema
>;
