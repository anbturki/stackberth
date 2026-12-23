import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceCustomDomainService } from "../../service-custom-domain.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerAttachCustomDomain(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "attach_custom_domain",
    {
      title: "Attach custom domain",
      description:
        "Point your own domain (e.g. app.yourcompany.com) at a service in the active workspace. The app must use tunnel networking. Returns the domain and its setup status; call get_custom_domain for the DNS records to add at your registrar.",
      inputSchema: {
        serviceId: z.string().min(1),
        domain: z.string().min(1).max(253),
      },
    },
    ({ serviceId, domain }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await serviceCustomDomainService.attach(
          orgId,
          serviceId,
          domain,
        );
        return { domain: row.customDomain, status: row.customDomainStatus };
      }),
  );
}
