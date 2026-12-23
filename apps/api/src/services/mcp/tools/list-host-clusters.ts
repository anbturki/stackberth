import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { hostClusterService } from "../../host-cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toHostClusterView } from "./lib/shape";

export function registerListHostClusters(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_host_clusters",
    {
      title: "List host clusters",
      description:
        "List every host cluster across all tenants (cross-tenant admin view). Requires the admin capability.",
      inputSchema: {},
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const rows = await hostClusterService.listAll();
        return { hostClusters: rows.map(toHostClusterView) };
      }),
  );
}
