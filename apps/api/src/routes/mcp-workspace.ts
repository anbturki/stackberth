import { Elysia } from "elysia";
import * as z from "zod";
import { sessionPlugin } from "../plugins/auth.plugin";
import { mcpConsentService } from "../services/mcp-consent.service";
import { mcpWorkspaceService } from "../services/mcp-workspace.service";

export const mcpConsentRoute = new Elysia({
  prefix: "/api/mcp/consent",
  tags: ["mcp"],
})
  .use(sessionPlugin)
  .get(
    "/",
    ({ userId, query }) =>
      mcpConsentService.getPending(userId, query.consent_code),
    {
      requireSession: true,
      query: z.object({ consent_code: z.string().min(1).max(128) }),
      detail: { summary: "Get a pending MCP access request" },
    },
  );

// Session-authed workspace picker for the OAuth consent flow: the consent page
// posts the chosen org here before accepting consent, so the MCP token resolves
// to it. Not host-org-scoped - the user picks any org they belong to.
export const mcpWorkspaceRoute = new Elysia({
  prefix: "/api/mcp/workspace",
  tags: ["mcp"],
})
  .use(sessionPlugin)
  .get(
    "/",
    async ({ userId }) => ({
      organizationId: await mcpWorkspaceService.current(userId),
    }),
    { requireSession: true, detail: { summary: "Get active MCP workspace" } },
  )
  .post(
    "/",
    async ({ userId, body }) => {
      await mcpWorkspaceService.select(userId, body.organizationId);
      return { ok: true };
    },
    {
      requireSession: true,
      body: z.object({ organizationId: z.string() }),
      detail: { summary: "Set active MCP workspace" },
    },
  );
