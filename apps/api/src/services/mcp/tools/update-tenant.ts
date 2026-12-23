import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { updateTenantInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { tenantService } from "../../tenant.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTenantView } from "./lib/shape";

export function registerUpdateTenant(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "update_tenant",
    {
      title: "Update tenant",
      description:
        "Update a tenant's branding, custom domain, subdomain, host-cluster pin, or self-serve flag. Requires the admin capability.",
      inputSchema: {
        tenantId: z.string().min(1),
        ...updateTenantInputSchema.shape,
      },
    },
    ({ tenantId, ...patch }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        return toTenantView(await tenantService.update(tenantId, patch));
      }),
  );
}
