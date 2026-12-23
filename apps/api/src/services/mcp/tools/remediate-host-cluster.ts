import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { hostClusterDoctorService } from "../../host-cluster-doctor.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerRemediateHostCluster(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "remediate_host_cluster",
    {
      title: "Remediate host cluster",
      description:
        "Apply the console-actionable fixes for a host cluster (install missing core addons, reinstall required addons whose workload is broken, provision the Cloudflare Tunnel connector, provision apiserver Access, resync the app-DNS wildcard, reconcile app edge certs), then re-diagnose. Idempotent and safe to retry. Config-secret gaps stay advisory - they are never auto-applied. Returns the per-action results plus the fresh diagnosis. Requires the admin capability.",
      inputSchema: { hostClusterId: z.string().min(1) },
    },
    ({ hostClusterId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return hostClusterDoctorService.remediate(hostClusterId);
      }),
  );
}
