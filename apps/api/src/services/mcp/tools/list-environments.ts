import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { projectService } from "../../project.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerListEnvironments(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_environments",
    {
      title: "List environments",
      description:
        "List the environments of a project in the active workspace.",
      inputSchema: { projectId: z.string().min(1) },
    },
    ({ projectId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const environments = await projectService.listEnvironments(
          orgId,
          projectId,
        );
        return { environments };
      }),
  );
}
