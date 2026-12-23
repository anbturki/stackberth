import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { managedServiceService } from "../../managed-service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toManagedServiceView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerListManagedServices(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_managed_services",
    {
      title: "List managed services",
      description:
        "List managed services (Postgres / Valkey / object store) in the active workspace. Optionally scope to one project.",
      inputSchema: { projectId: z.string().optional() },
    },
    ({ projectId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const rows = projectId
          ? await managedServiceService.listByProject(orgId, projectId)
          : await managedServiceService.listByOrg(orgId);
        return { managedServices: rows.map(toManagedServiceView) };
      }),
  );
}
