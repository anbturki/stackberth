import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { managedServiceService } from "../../managed-service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toManagedServiceView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerGetManagedService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_managed_service",
    {
      title: "Get managed service",
      description:
        "Get one managed service in the active workspace. Connection credentials are not included; use get_managed_service_credentials (write-scoped).",
      inputSchema: { managedServiceId: z.string().min(1) },
    },
    ({ managedServiceId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await managedServiceService.getById(
          orgId,
          managedServiceId,
        );
        return toManagedServiceView(row);
      }),
  );
}
