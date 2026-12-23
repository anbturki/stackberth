import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { clusterNodeService } from "../../cluster-node.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerListHostClusterNodes(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_host_cluster_nodes",
    {
      title: "List host cluster nodes",
      description:
        "List the server + agent nodes of a host cluster (join state, hostname, last-seen). Requires the admin capability.",
      inputSchema: { hostClusterId: z.string().min(1) },
    },
    ({ hostClusterId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const nodes =
          await clusterNodeService.listForHostCluster(hostClusterId);
        return { nodes };
      }),
  );
}
