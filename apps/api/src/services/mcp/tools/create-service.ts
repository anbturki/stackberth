import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  createServiceInputObjectSchema,
  createServiceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { serviceService } from "../../service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { parseInput } from "./lib/validate";
import { requireWorkspace } from "./lib/workspace";

export function registerCreateService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "create_service",
    {
      title: "Create service",
      description:
        "Create a service (app) in the active workspace. The slug is derived from the display name. projectId is optional: omit it to auto-create a fresh project, or pass an existing project's id to co-locate the app with a database in the same project (so they reach each other directly). networkScope sets reachability: public (internet), project (same project only), or workspace (any project in this workspace); defaults to public. builder=image needs an imageRef; builder=dockerfile from a git source needs repoFullName + installationId; an upload source needs a confirmed archiveKey.",
      inputSchema: createServiceInputObjectSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const parsed = parseInput(createServiceInputSchema, input);
        return serviceService.create(orgId, ctx.userId, parsed);
      }),
  );
}
