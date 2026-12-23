import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { buildOrchestratorService } from "../../build-orchestrator.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerCancelBuild(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "cancel_build",
    {
      title: "Cancel build",
      description:
        "Cancel an in-flight build in the active workspace. Deletes the build Job and marks the build cancelled. No-op if the build already finished.",
      inputSchema: { buildId: z.string().min(1) },
    },
    ({ buildId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return buildOrchestratorService.cancel(orgId, buildId);
      }),
  );
}
