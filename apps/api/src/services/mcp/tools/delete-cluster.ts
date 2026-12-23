import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { clusterService } from "../../cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerDeleteCluster(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "delete_cluster",
    {
      title: "Delete cluster",
      description:
        "Delete a cluster in the active workspace: removes its apps and storage. Not reversible.",
      inputSchema: { clusterId: z.string().min(1) },
    },
    ({ clusterId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        await clusterService.remove(orgId, clusterId);
        return { deleted: true, clusterId };
      }),
  );
}
