import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { workspaceUsageService } from "../../workspace-usage.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetUsage(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "get_usage",
    {
      title: "Get workspace usage",
      description:
        "Read the active workspace's usage for the current window: each meter's used amount, its limit, percent used, and status (ok / near limit / over limit), plus the per-app breakdown, how many meters are near their limit, and when the window resets. Units are product-friendly (vCPU-hours for compute, byte-hours for memory, minutes for builds, bytes for storage/egress). Meters without a data source yet report as not-yet-metered. Check this to see how much of your plan you have consumed before scaling an app.",
      inputSchema: {},
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return workspaceUsageService.get(orgId);
      }),
  );
}
