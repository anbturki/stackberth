import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { projectService } from "../../project.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerDeleteEnvironment(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "delete_environment",
    {
      title: "Delete environment",
      description:
        "Delete a non-production environment from a project in the active workspace. Fails if the environment still has dependents (env vars, deploys, builds, managed services, template instances).",
      inputSchema: {
        projectId: z.string().min(1),
        environmentId: z.string().min(1),
      },
    },
    ({ projectId, environmentId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        await projectService.deleteEnvironment(orgId, projectId, environmentId);
        return { deleted: true, environmentId };
      }),
  );
}
