import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { hostClusterService } from "../../host-cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toHostClusterView } from "./lib/shape";

export function registerGetHostCluster(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_host_cluster",
    {
      title: "Get host cluster",
      description:
        "Get one host cluster by id (cross-tenant admin view). Requires the admin capability.",
      inputSchema: { hostClusterId: z.string().min(1) },
    },
    ({ hostClusterId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return toHostClusterView(
          await hostClusterService.getById(hostClusterId),
        );
      }),
  );
}
