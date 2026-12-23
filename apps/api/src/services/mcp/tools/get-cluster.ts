import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { clusterService } from "../../cluster.service";
import type { McpContext } from "../context";
import { McpToolError, runGuarded } from "./lib/guard";
import { toClusterView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerGetCluster(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "get_cluster",
    {
      title: "Get cluster",
      description:
        "Get one cluster in the active workspace, refreshing its provisioning state from ArgoCD.",
      inputSchema: { clusterId: z.string().min(1) },
    },
    ({ clusterId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await clusterService.getWithRefreshedStatus(
          orgId,
          clusterId,
        );
        if (!row) throw new McpToolError("Cluster not found.");
        return toClusterView(row);
      }),
  );
}
