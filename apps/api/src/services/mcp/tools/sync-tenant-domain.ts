import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { tenantService } from "../../tenant.service";
import { reconcileTenantCustomHostname } from "../../tenant-domain-sync.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerSyncTenantDomain(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "sync_tenant_domain",
    {
      title: "Sync tenant custom domain",
      description:
        "Re-register the tenant's Cloudflare custom hostname and refresh its verification status. Returns the sync outcome and the current CF verification status. Requires the admin capability.",
      inputSchema: { tenantId: z.string().min(1) },
    },
    ({ tenantId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        await tenantService.getById(tenantId);
        const result = await reconcileTenantCustomHostname(tenantId);
        return result.status === "registered"
          ? { status: result.status, verificationStatus: result.cfStatus }
          : { status: result.status };
      }),
  );
}
