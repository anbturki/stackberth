import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { mcpWorkspaceService } from "../../mcp-workspace.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerListWorkspaces(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_workspaces",
    {
      title: "List workspaces",
      description:
        "List the workspaces (organizations) the caller belongs to. The active one is flagged; use select_workspace to change it.",
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const workspaces = await mcpWorkspaceService.listWorkspaces(ctx.userId);
        return {
          activeOrganizationId: ctx.organizationId,
          workspaces: workspaces.map((w) => ({
            ...w,
            active: w.organizationId === ctx.organizationId,
          })),
        };
      }),
  );
}
