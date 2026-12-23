import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { updateResourceOverridesInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { clusterService } from "../../cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toClusterView } from "./lib/shape";

export function registerSetResourceOverrides(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "set_resource_overrides",
    {
      title: "Set vCluster resource overrides",
      description:
        "Set or clear (pass null) resource overrides on a vCluster deploy target (the dormant `clusters` table), reapplied in the background. NOTE: this does NOT change a tenant's live namespace quota - for that, set tier/resourceOverrides via update_host_cluster. Requires the admin capability.",
      inputSchema: {
        clusterId: z.string().min(1),
        ...updateResourceOverridesInputSchema.shape,
      },
    },
    ({ clusterId, resourceOverrides }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return toClusterView(
          await clusterService.setResourceOverrides(
            clusterId,
            resourceOverrides,
          ),
        );
      }),
  );
}
