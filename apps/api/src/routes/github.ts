// Tenant-facing GitHub App routes. The callback redirect, the signed install
// request and the webhook receiver are public; every other route needs a session.

import { Elysia, redirect } from "elysia";
import { github } from "stackberth-core/clients";
import * as z from "zod";
import { serializeCredential } from "../lib/serialize";
import { authPlugin, sessionPlugin } from "../plugins/auth.plugin";
import { githubService } from "../services/github.service";
import { githubWebhookService } from "../services/github-webhook.service";

const installCallbackQuery = z.object({
  state: z.string(),
  installation_id: z.coerce.number().int().positive(),
  setup_action: z.string(),
  code: z.string().min(1),
});

const installRequestInput = z.object({
  request: z.string().min(1).max(4096),
});

async function redirectOrExplain(url: Promise<string>): Promise<Response> {
  try {
    return redirect(await url);
  } catch (err) {
    const page = githubService.problemPage(err);
    if (!page) throw err;
    return redirect(page);
  }
}

export const githubRoute = new Elysia({
  prefix: "/api/integrations/github",
  tags: ["github"],
})
  .use(authPlugin)
  .use(sessionPlugin)
  // GitHub returns to one registered URL, on the platform's own origin.
  .get(
    "/callback",
    ({ request, query }) =>
      redirectOrExplain(
        githubService.continueCallback({
          state: query.state,
          code: query.code,
          installationId: query.installation_id,
          search: new URL(request.url).search,
        }),
      ),
    {
      query: installCallbackQuery,
      detail: { summary: "GitHub App install callback (public)" },
    },
  )
  .get(
    "/callback/complete",
    ({ query, userId }) =>
      redirectOrExplain(
        githubService.completeInstall({
          userId,
          state: query.state,
          code: query.code,
          installationId: query.installation_id,
        }),
      ),
    {
      requireSession: true,
      query: installCallbackQuery,
      detail: {
        summary: "Finish a GitHub App install as the user who started it",
      },
    },
  )
  .get(
    "/install-request",
    ({ query }) => githubService.getPendingInstall(query.request),
    {
      query: installRequestInput,
      detail: { summary: "Get a GitHub connection that waits for approval" },
    },
  )
  .post(
    "/install-request",
    ({ body }) => githubService.confirmInstall(body.request),
    {
      body: installRequestInput,
      detail: { summary: "Approve a pending GitHub connection" },
    },
  )
  .get(
    "/install-url",
    async ({ query, orgId, user }) => {
      const url = await githubService.getInstallUrl(orgId, user.id, {
        redirectPath: query.redirectPath,
      });
      return { url };
    },
    {
      auth: true,
      query: z.object({
        // Bounded to keep signed state blob small; same-origin filter is in
        // safeRedirectPath (callback side).
        redirectPath: z.string().max(512).optional(),
      }),
      detail: {
        summary:
          "Signed GitHub App install URL for the active org; optional redirectPath returns the user to a specific page after install",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  // Server-side variant used by static <a href> links on the integrations
  // and credentials pages: same orgId resolution as /install-url but
  // 302-redirects to the signed URL so the page doesn't need JS to call
  // the JSON endpoint.
  .get(
    "/install",
    async ({ query, orgId, user }) => {
      const url = await githubService.getInstallUrl(orgId, user.id, {
        redirectPath: query.redirectPath,
      });
      return redirect(url);
    },
    {
      auth: true,
      query: z.object({
        redirectPath: z.string().max(512).optional(),
      }),
      detail: {
        summary:
          "Redirect to the signed GitHub App install URL for the active org",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/installations",
    async ({ orgId }) => {
      const rows = await githubService.listForOrg(orgId);
      return rows.map(serializeCredential);
    },
    {
      auth: true,
      detail: {
        summary: "List GitHub App installations for the active org",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/installations/:id",
    async ({ params, orgId }) => {
      await githubService.softRevoke(orgId, params.id);
      return { ok: true };
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Soft-revoke a GitHub App installation (sets status=revoked)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  // Wizard probes: list repos, list branches, probe file existence.
  // `:id` is the credential row id (the public stable id we expose).
  // The handler resolves it to the GitHub-side installation_id internally
  // so the numeric installation id never appears in URLs.
  .get(
    "/installations/:id/repos",
    async ({ params, orgId }) => {
      const installationId = await githubService.resolveInstallationId(
        orgId,
        params.id,
      );
      return github.listInstallationRepos(installationId);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "List repos accessible to a GitHub App installation",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/installations/:id/branches",
    async ({ params, query, orgId }) => {
      const installationId = await githubService.resolveInstallationId(
        orgId,
        params.id,
      );
      return github.listRepoBranches(installationId, query.owner, query.repo);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      query: z.object({ owner: z.string(), repo: z.string() }),
      detail: {
        summary: "List branches for a repo accessible to an installation",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/installations/:id/tree",
    async ({ params, query, orgId }) => {
      const installationId = await githubService.resolveInstallationId(
        orgId,
        params.id,
      );
      return github.listRepoTree(
        installationId,
        query.owner,
        query.repo,
        query.ref,
      );
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      query: z.object({
        owner: z.string(),
        repo: z.string(),
        ref: z.string(),
      }),
      detail: {
        summary: "Recursive directory tree for a repo at a ref (wizard picker)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/installations/:id/file",
    async ({ params, query, orgId }) => {
      const installationId = await githubService.resolveInstallationId(
        orgId,
        params.id,
      );
      const exists = await github.repoFileExists(
        installationId,
        query.owner,
        query.repo,
        query.path,
        query.ref,
      );
      // When the Dockerfile is present, report its EXPOSE port so the create
      // wizard can pre-fill the port field. serviceService.create runs the same
      // detection server-side, so a client that skips this probe (MCP, CLI)
      // still lands on the right port.
      const port = exists
        ? await githubService.detectExposePort({
            installationId,
            owner: query.owner,
            repo: query.repo,
            path: query.path,
            ref: query.ref,
          })
        : null;
      return { exists, port };
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      query: z.object({
        owner: z.string(),
        repo: z.string(),
        path: z.string(),
        ref: z.string(),
      }),
      detail: {
        summary:
          "Probe whether a file exists at a ref in a repo; when a Dockerfile, also returns its EXPOSE port",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  // Public webhook receiver. parse: "text" hands us the raw UTF-8 body so
  // HMAC verification sees the exact bytes GitHub sent (any JSON parse would
  // re-serialize and break the hash). The body schema is intentionally raw
  // here - real validation lives inside the service after the signature
  // check passes.
  .post(
    "/webhooks",
    async ({ body, request, status }) => {
      const rawBody = typeof body === "string" ? body : "";
      const result = await githubWebhookService.receive({
        rawBody,
        signature: request.headers.get("x-hub-signature-256"),
        deliveryId: request.headers.get("x-github-delivery"),
        eventType: request.headers.get("x-github-event"),
      });
      return status(result.duplicate ? 200 : 202, {
        ok: true,
        eventId: result.row.id,
        duplicate: result.duplicate,
      });
    },
    {
      parse: "text",
      detail: {
        summary: "GitHub webhook receiver (public; HMAC-SHA256 verified)",
      },
    },
  );
