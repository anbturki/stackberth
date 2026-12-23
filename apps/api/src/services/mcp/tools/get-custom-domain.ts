import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceCustomDomainService } from "../../service-custom-domain.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetCustomDomain(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_custom_domain",
    {
      title: "Get custom domain status",
      description:
        "Read a service's custom-domain setup status and the exact DNS records to add at your registrar (name, type, value). status is null when no custom domain is attached to the service.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceCustomDomainService.getStatus(orgId, serviceId);
      }),
  );
}
