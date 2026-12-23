import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { clusterTierSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { clusterService } from "../../cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toClusterView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerChangeClusterTier(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "change_cluster_tier",
    {
      title: "Change vCluster tier",
      description:
        "Change a vCluster's tier in the active workspace (the dormant `clusters` table); re-applies its resource profile in the background. NOTE: this is the per-org vCluster deploy target, not a tenant's live namespace quota - for that, set tier via update_host_cluster.",
      inputSchema: {
        clusterId: z.string().min(1),
        tier: clusterTierSchema,
      },
    },
    ({ clusterId, tier }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await clusterService.changeTier(orgId, clusterId, tier);
        return toClusterView(row);
      }),
  );
}
