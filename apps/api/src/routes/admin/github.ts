// Cross-org GitHub surfaces for platform admins:
// - list installations
// - list webhook events
// - replay a webhook event

import { listGithubEventsQuerySchema } from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import * as z from "zod";
import { serializeWebhookEvent } from "../../lib/serialize";
import { adminPlugin } from "../../plugins/admin.plugin";
import { githubService } from "../../services/github.service";
import { githubWebhookService } from "../../services/github-webhook.service";

export const adminGithubRoute = new Elysia({
  prefix: "/api/admin/integrations/github",
  tags: ["admin"],
})
  .use(adminPlugin)
  .get(
    "/installations",
    async () => {
      const rows = await githubService.listAllAcrossOrgs();
      return rows.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        orgName: row.orgName,
        orgSlug: row.orgSlug,
        account: row.account,
        label: row.label,
        status: row.status,
        createdAt:
          row.createdAt instanceof Date
            ? row.createdAt.toISOString()
            : row.createdAt,
        lastUsedAt:
          row.lastUsedAt instanceof Date
            ? row.lastUsedAt.toISOString()
            : row.lastUsedAt,
      }));
    },
    {
      requirePlatformAdmin: true,
      detail: {
        summary: "Cross-org list of GitHub App installations (admin only)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/events",
    async ({ query }) => {
      const rows = await githubWebhookService.list({
        type: query.type,
        installationId: query.installationId,
        limit: query.limit,
      });
      return rows.map(serializeWebhookEvent);
    },
    {
      requirePlatformAdmin: true,
      query: listGithubEventsQuerySchema,
      detail: {
        summary: "List GitHub webhook events (admin only)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/events/:id/replay",
    async ({ params }) => {
      const row = await githubWebhookService.replay(params.id);
      return serializeWebhookEvent(row);
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Replay all handlers for a webhook event (admin only)",
        security: [{ bearerAuth: [] }],
      },
    },
  );
