import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { templateService } from "../../template.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerListTemplates(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_templates",
    {
      title: "List templates",
      description:
        "List templates visible to the active workspace (its own, public, and builtin templates).",
      inputSchema: {},
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const templates = await templateService.list(orgId);
        return { templates };
      }),
  );
}
