import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { adminWorkloadsService } from "../../admin-workloads.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerInspectWorkloads(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "inspect_workloads",
    {
      title: "Inspect workloads",
      description:
        "Cross-org map of every deployment (org / project / environment + service count), derived from desired state. Requires the admin capability.",
      inputSchema: {},
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const rows = await adminWorkloadsService.listNamespaces();
        return {
          workloads: rows.map((w) => ({
            orgId: w.orgId,
            orgSlug: w.orgSlug,
            orgName: w.orgName,
            tenantId: w.tenantId,
            projectId: w.projectId,
            projectSlug: w.projectSlug,
            projectName: w.projectName,
            environmentId: w.environmentId,
            envSlug: w.envSlug,
            envName: w.envName,
            serviceCount: w.serviceCount,
            createdAt: w.createdAt,
          })),
        };
      }),
  );
}
