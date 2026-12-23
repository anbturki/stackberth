import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { createProjectInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { projectService } from "../../project.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerCreateProject(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "create_project",
    {
      title: "Create project",
      description:
        "Create a project in the active workspace. The slug is derived from the display name; a production environment is created automatically.",
      inputSchema: createProjectInputSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return projectService.create(orgId, ctx.userId, input);
      }),
  );
}
