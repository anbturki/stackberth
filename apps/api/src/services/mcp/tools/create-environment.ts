import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { createEnvironmentInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { projectService } from "../../project.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerCreateEnvironment(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "create_environment",
    {
      title: "Create environment",
      description:
        "Add an environment to a project in the active workspace. The environment slug is the handle you reference and is set here.",
      inputSchema: {
        projectId: z.string().min(1),
        ...createEnvironmentInputSchema.shape,
      },
    },
    ({ projectId, ...input }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return projectService.createEnvironment(orgId, projectId, input);
      }),
  );
}
