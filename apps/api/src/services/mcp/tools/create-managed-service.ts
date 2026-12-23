import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  createManagedServiceInputObjectSchema,
  createManagedServiceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { managedServiceService } from "../../managed-service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toManagedServiceView } from "./lib/shape";
import { parseInput } from "./lib/validate";
import { requireWorkspace } from "./lib/workspace";

export function registerCreateManagedService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "create_managed_service",
    {
      title: "Create managed service",
      description:
        "Provision a managed Postgres / Valkey / object store in the active workspace. projectId is optional: omit it to auto-create a fresh project, or pass an existing project's id to co-locate the database with the app that consumes it (so the app reaches it directly). networkScope sets reachability: project (same project only, default), workspace (any project in this workspace - use this when the consuming app lives in a different project), or public (external endpoint). The slug is the identifier the env var prefix derives from; provisioning runs in the background, so the returned row starts pending. A bootstrap password may be supplied in the spec or is generated.",
      inputSchema: createManagedServiceInputObjectSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const parsed = parseInput(createManagedServiceInputSchema, input);
        const row = await managedServiceService.create(
          orgId,
          ctx.userId,
          parsed,
        );
        return toManagedServiceView(row);
      }),
  );
}
