import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceService } from "../../service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerDeleteService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "delete_service",
    {
      title: "Delete service",
      description:
        "Permanently delete a service in the active workspace: drains its builds, removes the synthesized workloads, and hard-deletes the service with its environments, deploys, and build history. Not reversible.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        await serviceService.hardDelete(orgId, serviceId);
        return { deleted: true, serviceId };
      }),
  );
}
