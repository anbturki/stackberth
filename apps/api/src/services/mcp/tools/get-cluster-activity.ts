import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { POD_LOG_SCOPE } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { buildFeed } from "../../cluster-activity.service";
import type { McpContext } from "../context";
import { McpToolError, runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetClusterActivity(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_cluster_activity",
    {
      title: "Get cluster activity",
      description:
        "Get a recent activity feed (events, deployment state, instance log entries) for a cluster in the active workspace.",
      inputSchema: {
        clusterId: z.string().min(1),
        scope: z
          .enum([POD_LOG_SCOPE.OFF, POD_LOG_SCOPE.FAILING, POD_LOG_SCOPE.ALL])
          .optional(),
      },
    },
    ({ clusterId, scope }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const feed = await buildFeed(orgId, clusterId, scope);
        if (!feed) throw new McpToolError("Cluster not found.");
        return feed;
      }),
  );
}
