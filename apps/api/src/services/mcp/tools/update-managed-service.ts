import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  updateManagedServiceInputObjectSchema,
  updateManagedServiceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { managedServiceService } from "../../managed-service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toManagedServiceView } from "./lib/shape";
import { parseInput } from "./lib/validate";
import { requireWorkspace } from "./lib/workspace";

export function registerUpdateManagedService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "update_managed_service",
    {
      title: "Update managed service",
      description:
        "Update a managed service's attach policy, env-var key, display name, or network scope (public / project / workspace) in the active workspace.",
      inputSchema: {
        managedServiceId: z.string().min(1),
        ...updateManagedServiceInputObjectSchema.shape,
      },
    },
    ({ managedServiceId, ...rest }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const patch = parseInput(updateManagedServiceInputSchema, rest);
        const row = await managedServiceService.update(
          orgId,
          managedServiceId,
          patch,
        );
        return toManagedServiceView(row);
      }),
  );
}
