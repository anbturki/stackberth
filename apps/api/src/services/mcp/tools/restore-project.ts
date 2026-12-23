import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { projectService } from "../../project.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerRestoreProject(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "restore_project",
    {
      title: "Restore project",
      description:
        "Restore a previously archived project in the active workspace.",
      inputSchema: { projectId: z.string().min(1) },
    },
    ({ projectId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return projectService.restore(orgId, projectId);
      }),
  );
}
