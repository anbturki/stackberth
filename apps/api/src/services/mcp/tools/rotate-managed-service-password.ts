import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { managedServiceService } from "../../managed-service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerRotateManagedServicePassword(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "rotate_managed_service_password",
    {
      title: "Rotate managed service password",
      description:
        "Rotate a managed Postgres service's password in the active workspace. Updates the cluster Secret and re-injects the connection env var into attached services.",
      inputSchema: { managedServiceId: z.string().min(1) },
    },
    ({ managedServiceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return managedServiceService.rotatePostgresPassword(
          orgId,
          managedServiceId,
        );
      }),
  );
}
