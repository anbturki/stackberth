import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { updateEnvironmentInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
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
