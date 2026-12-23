import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { projectService } from "../../project.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerListProjects(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description:
        "List the projects in the active workspace. Archived projects are excluded unless includeDeleted is set.",
      inputSchema: { includeDeleted: z.boolean().optional() },
    },
    ({ includeDeleted }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const projects = await projectService.list(orgId, {
          deleted: includeDeleted ?? false,
        });
        return { projects };
      }),
  );
}
