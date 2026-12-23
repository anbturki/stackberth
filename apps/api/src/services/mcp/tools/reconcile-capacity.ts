import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { reconcileCapacityForHostCluster } from "../../capacity/reconciler.service";
import { hostClusterService } from "../../host-cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerReconcileCapacity(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "reconcile_capacity",
    {
      title: "Right-size a host cluster",
      description:
        "Run a KRR scan on a host cluster and compute right-sized CPU requests / memory limits for its services (overcommit CPU, never memory). dryRun=true (default) returns the proposed before -> after changes and mutates nothing; dryRun=false persists them to each service and resizes running pods in place (no restart). The scan spawns a Job and can take a few minutes. Requires the admin capability.",
      inputSchema: {
        hostClusterId: z.string().min(1),
        dryRun: z.boolean().default(true),
      },
    },
    ({ hostClusterId, dryRun }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const hostCluster = await hostClusterService.getById(hostClusterId);
        return reconcileCapacityForHostCluster(hostCluster, { dryRun });
      }),
  );
}
