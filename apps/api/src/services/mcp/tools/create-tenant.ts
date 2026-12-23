import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { createTenantInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { tenantService } from "../../tenant.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTenantView } from "./lib/shape";

export function registerCreateTenant(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "create_tenant",
    {
      title: "Create tenant",
      description:
        "Create a tenant (white-label reseller). The slug is derived from the display name; the subdomain defaults to it. Requires the admin capability.",
      inputSchema: createTenantInputSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return toTenantView(await tenantService.create(input));
      }),
  );
}
