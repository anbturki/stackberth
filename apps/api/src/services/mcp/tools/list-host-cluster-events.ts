import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { clusterBootstrapEventsRepository } from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { hostClusterService } from "../../host-cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerListHostClusterEvents(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_host_cluster_events",
    {
      title: "List host cluster events",
      description:
        "Ordered bootstrap-progress events written by install.sh during a host cluster's join (stage, status, timing). Requires the admin capability.",
      inputSchema: { hostClusterId: z.string().min(1) },
    },
    ({ hostClusterId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        await hostClusterService.getById(hostClusterId);
        const rows =
          await clusterBootstrapEventsRepository.listByHostCluster(
            hostClusterId,
          );
        return {
          events: rows.map((r) => ({
            id: r.id,
            requestedRole: r.requestedRole,
            stage: r.stage,
            status: r.status,
            message: r.message,
            durationMs: r.durationMs,
            occurredAt: r.occurredAt,
          })),
        };
      }),
  );
}
