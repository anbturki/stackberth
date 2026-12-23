import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { managedServiceService } from "../../managed-service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toManagedServiceView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerDeleteManagedService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "delete_managed_service",
    {
      title: "Delete managed service",
      description:
        "Delete a managed service in the active workspace: tears down its cluster workloads, detaches its env var from every service, and removes the row. Not reversible.",
      inputSchema: { managedServiceId: z.string().min(1) },
    },
    ({ managedServiceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await managedServiceService.delete(orgId, managedServiceId);
        return toManagedServiceView(row);
      }),
  );
}
