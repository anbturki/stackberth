import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { createHostClusterInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { hostClusterService } from "../../host-cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toHostClusterView } from "./lib/shape";

export function registerCreateHostCluster(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "create_host_cluster",
    {
      title: "Create host cluster",
      description:
        "Create a host cluster row (starts pending; the slug derives from the display name). Set `tier` (hobby|pro) to size the tenant's per-namespace resource quota; defaults to hobby. Tailscale OAuth bootstrap is the separate bootstrap_host_cluster step. Requires the admin capability.",
      inputSchema: createHostClusterInputSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return toHostClusterView(await hostClusterService.create(input));
      }),
  );
}
