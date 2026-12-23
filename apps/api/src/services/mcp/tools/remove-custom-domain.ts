import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceCustomDomainService } from "../../service-custom-domain.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerRemoveCustomDomain(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "remove_custom_domain",
    {
      title: "Remove custom domain",
      description:
        "Detach the custom domain from a service in the active workspace and stop serving traffic on it. Safe to call when no domain is attached.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        await serviceCustomDomainService.remove(orgId, serviceId);
        return { removed: true };
      }),
  );
}
