import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { workspaceLimitsService } from "../../workspace-limits.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetWorkspaceLimits(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_workspace_limits",
    {
      title: "Get workspace limits",
      description:
        "Read the active workspace's resource plan: the total vCPU, memory, running-instance, volume, and storage ceiling for the whole workspace, plus the maximum any single app may use. Check this before creating or scaling an app to know your available headroom.",
      inputSchema: {},
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return workspaceLimitsService.get(orgId);
      }),
  );
}
