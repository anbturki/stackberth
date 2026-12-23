import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { clusterService } from "../../cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toClusterView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerListClusters(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_clusters",
    {
      title: "List clusters",
      description: "List the per-org clusters in the active workspace.",
      inputSchema: {},
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const rows = await clusterService.list(orgId);
        return { clusters: rows.map(toClusterView) };
      }),
  );
}
