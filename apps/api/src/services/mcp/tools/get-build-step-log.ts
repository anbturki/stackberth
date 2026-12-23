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

export function registerGetBuildStepLog(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_build_step_log",
    {
      title: "Get build step log",
      description:
        "Get the captured log output of one build step in the active workspace.",
      inputSchema: { stepId: z.string().min(1) },
    },
    ({ stepId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const step = await buildStepsRepository.getById(stepId);
        // The steps repo has no org filter; the parent build's org lookup is
        // the isolation check.
        if (
          !step ||
          !(await buildJobsRepository.getById(step.buildJobId, orgId))
        )
          throw new McpToolError("Build step not found.");
        return toBuildStepLogView(step);
      }),
  );
}
