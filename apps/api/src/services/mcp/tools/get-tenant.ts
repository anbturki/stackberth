import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { tenantService } from "../../tenant.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTenantView } from "./lib/shape";

export function registerGetTenant(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "get_tenant",
    {
      title: "Get tenant",
      description:
        "Get one tenant by id (cross-tenant admin view). Requires the admin capability.",
      inputSchema: { tenantId: z.string().min(1) },
    },
    ({ tenantId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return toTenantView(await tenantService.getById(tenantId));
      }),
  );
}
