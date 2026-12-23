import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { hostClusterDoctorService } from "../../host-cluster-doctor.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerDoctorHostCluster(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "doctor_host_cluster",
    {
      title: "Diagnose host cluster",
      description:
        "Read-only diagnosis of a host cluster: platform config preflight + live health + core-addon presence, each check carrying a remediation hint. Requires the admin capability.",
      inputSchema: { hostClusterId: z.string().min(1) },
    },
    ({ hostClusterId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return hostClusterDoctorService.diagnose(hostClusterId);
      }),
  );
}
