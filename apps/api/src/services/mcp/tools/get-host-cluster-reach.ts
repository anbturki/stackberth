import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getHostClusterReach } from "../../host-cluster-reach.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerGetHostClusterReach(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_host_cluster_reach",
    {
      title: "Get host cluster reach",
      description:
        "Reach/tunnel status for a host cluster in one call: reach mode, the app wildcard host, public ingress IPs (public-ip mode), and - in tunnel mode - the Cloudflare tunnel id, its cfargotunnel CNAME target, whether platform tunnel credentials are configured, and live cloudflared connector readiness. No secrets are returned. Requires the admin capability.",
      inputSchema: { hostClusterId: z.string().min(1) },
    },
    ({ hostClusterId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return getHostClusterReach(hostClusterId);
      }),
  );
}
