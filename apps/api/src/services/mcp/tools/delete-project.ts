import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { projectService } from "../../project.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerDeleteProject(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "delete_project",
    {
      title: "Delete project",
      description:
        "Archive a project in the active workspace (soft delete). Restore it with restore_project.",
      inputSchema: { projectId: z.string().min(1) },
    },
    ({ projectId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return projectService.softDelete(orgId, projectId);
      }),
  );
}
