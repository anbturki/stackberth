import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  buildJobsRepository,
  buildStepsRepository,
} from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpContext } from "../context";
import { McpToolError, runGuarded } from "./lib/guard";
import { toBuildStepLogView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerGetBuildLogs(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "get_build_logs",
    {
      title: "Get build logs",
      description:
        "Get the captured log output of every step of a build in the active workspace, in order.",
      inputSchema: { buildId: z.string().min(1) },
    },
    ({ buildId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const build = await buildJobsRepository.getById(buildId, orgId);
        if (!build) throw new McpToolError("Build not found.");
        const steps = await buildStepsRepository.listByBuild(buildId);
        return { steps: steps.map(toBuildStepLogView) };
      }),
  );
}
