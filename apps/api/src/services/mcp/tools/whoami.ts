import { organizationsRepository } from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { capabilities } from "../capability";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

// Ungated: any authenticated token may introspect its own identity + scopes.
export function registerWhoami(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "whoami",
    {
      title: "Who am I",
      description:
        "Return the authenticated identity, granted capabilities, and active workspace for this MCP session.",
    },
    () =>
      runGuarded(ctx, null, async () => {
        const org = ctx.organizationId
          ? await organizationsRepository.getById(ctx.organizationId)
          : null;
        return {
          userId: ctx.userId,
          email: ctx.email,
          platformRole: ctx.platformRole,
          scopes: ctx.scopes,
          capabilities: capabilities(ctx),
          workspaceSelected: ctx.organizationId !== null,
          workspace: org
            ? { organizationId: org.id, name: org.name, slug: org.slug }
            : null,
        };
      }),
  );
}
