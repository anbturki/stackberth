import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { hostClusterService } from "../../host-cluster.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toHostClusterView } from "./lib/shape";

export function registerBootstrapHostCluster(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "bootstrap_host_cluster",
    {
      title: "Bootstrap host cluster",
      description:
        "Run Tailscale OAuth issuance + ACL patch for a host cluster (applies to pending first-connect and failed retry). The one-time OAuth client secret is returned ONCE for install.sh - store it now. Requires the admin capability.",
      inputSchema: { hostClusterId: z.string().min(1) },
    },
    ({ hostClusterId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const { row, tailscaleOauthClientSecret } =
          await hostClusterService.bootstrap(hostClusterId);
        return { ...toHostClusterView(row), tailscaleOauthClientSecret };
      }),
  );
}
