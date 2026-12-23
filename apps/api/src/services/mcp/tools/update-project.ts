import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { updateProjectInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { projectService } from "../../project.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerUpdateProject(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "update_project",
    {
      title: "Update project",
      description:
        "Update a project's display name or network-policy posture in the active workspace. The slug is immutable.",
      inputSchema: {
        projectId: z.string().min(1),
        ...updateProjectInputSchema.shape,
      },
    },
    ({ projectId, ...patch }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return projectService.update(orgId, projectId, patch);
      }),
  );
}
