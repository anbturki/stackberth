import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { createClusterInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { clusterService } from "../../cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toClusterView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerCreateCluster(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "create_cluster",
    {
      title: "Create cluster",
      description:
        "Provision a per-org vCluster in the active workspace. Provisioning runs in the background, so the returned row starts in a provisioning state.",
      inputSchema: createClusterInputSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await clusterService.create(orgId, input);
        return toClusterView(row);
      }),
  );
}
