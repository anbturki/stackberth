import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { updateHostClusterInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { hostClusterService } from "../../host-cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toHostClusterView } from "./lib/shape";

export function registerUpdateHostCluster(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "update_host_cluster",
    {
      title: "Update host cluster",
      description:
        "Update a host cluster's display name, reach mode, ingress IPs, tenant (change allowed only while pending/failed), or its metering plan: `tier` (hobby|pro) and `resourceOverrides` (per-cluster CPU/memory/pod caps deep-merged over the tier; null clears). This is the LIVE per-tenant quota the deploy path enforces. The slug is immutable. Requires the admin capability.",
      inputSchema: {
        hostClusterId: z.string().min(1),
        ...updateHostClusterInputSchema.shape,
      },
    },
    ({ hostClusterId, ...patch }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return toHostClusterView(
          await hostClusterService.update(hostClusterId, patch),
        );
      }),
  );
}
