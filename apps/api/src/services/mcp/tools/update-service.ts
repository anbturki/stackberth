import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  updateServiceInputObjectSchema,
  updateServiceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceService } from "../../service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { parseInput } from "./lib/validate";
import { requireWorkspace } from "./lib/workspace";

export function registerUpdateService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "update_service",
    {
      title: "Update service",
      description:
        "Update a service's mutable config (display name, branch, builder, dockerfile/context path, port, exposure, scaling) in the active workspace. Provide at least one field. Slug and kind are immutable.",
      inputSchema: {
        serviceId: z.string().min(1),
        ...updateServiceInputObjectSchema.shape,
      },
    },
    ({ serviceId, ...rest }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const patch = parseInput(updateServiceInputSchema, rest);
        return serviceService.update(orgId, serviceId, patch);
      }),
  );
}
