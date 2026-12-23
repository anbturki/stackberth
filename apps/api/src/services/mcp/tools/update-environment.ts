import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { MCP_SCOPES } from "stackberth-common/constants";
import { updateEnvironmentInputSchema } from "stackberth-common/schemas";
import { z } from "zod";
import { projectService } from "../../project.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerUpdateEnvironment(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "update_environment",
    {
      title: "Update environment",
      description:
        "Update an environment's slug or display name within a project in the active workspace.",
      inputSchema: {
        projectId: z.string().min(1),
        environmentId: z.string().min(1),
        ...updateEnvironmentInputSchema.shape,
      },
    },
    ({ projectId, environmentId, ...patch }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return projectService.updateEnvironment(
          orgId,
          projectId,
          environmentId,
          patch,
        );
      }),
  );
}
