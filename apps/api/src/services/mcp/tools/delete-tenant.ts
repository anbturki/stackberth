import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { tenantService } from "../../tenant.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerDeleteTenant(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "delete_tenant",
    {
      title: "Delete tenant",
      description:
        "Soft-delete a tenant (the platform tenant cannot be deleted). Requires the admin capability.",
      inputSchema: { tenantId: z.string().min(1) },
    },
    ({ tenantId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        await tenantService.softDelete(tenantId);
        return { deleted: true, tenantId };
      }),
  );
}
