import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { tenantService } from "../../tenant.service";
import { probeTenantDomains } from "../../tenant-probe.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerProbeTenant(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "probe_tenant",
    {
      title: "Probe tenant domains",
      description:
        "HEAD-probe each public host of a tenant (subdomain + custom domain) with a 5s timeout and report reachability + HTTP status. Requires the admin capability.",
      inputSchema: { tenantId: z.string().min(1) },
    },
    ({ tenantId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return probeTenantDomains(await tenantService.getById(tenantId));
      }),
  );
}
