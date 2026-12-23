import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { buildJobsRepository } from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpContext } from "../context";
import { McpToolError, runGuarded } from "./lib/guard";
import { toBuildView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerGetBuild(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "get_build",
    {
      title: "Get build",
      description: "Get one build in the active workspace by id.",
      inputSchema: { buildId: z.string().min(1) },
    },
    ({ buildId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await buildJobsRepository.getById(buildId, orgId);
        if (!row) throw new McpToolError("Build not found.");
        return toBuildView(row);
      }),
  );
}
