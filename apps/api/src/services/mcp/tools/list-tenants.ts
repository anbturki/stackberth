import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { tenantService } from "../../tenant.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTenantView } from "./lib/shape";

export function registerListTenants(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_tenants",
    {
      title: "List tenants",
      description:
        "List every tenant on the platform (cross-tenant admin view). Requires the admin capability.",
      inputSchema: {},
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const rows = await tenantService.listAll();
        return { tenants: rows.map(toTenantView) };
      }),
  );
}
