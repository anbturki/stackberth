import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  buildJobsRepository,
  buildStepsRepository,
} from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpContext } from "../context";
import { McpToolError, runGuarded } from "./lib/guard";
import { toBuildStepView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerListBuildSteps(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_build_steps",
    {
      title: "List build steps",
      description:
        "List the pipeline steps (clone / build / deploy / run / endpoint) of a build, with per-step status. Step logs come from get_build_step_log.",
      inputSchema: { buildId: z.string().min(1) },
    },
    ({ buildId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        // buildStepsRepository.listByBuild is not org-scoped; the org-checked
        // parent lookup is what enforces isolation before reading its steps.
        const build = await buildJobsRepository.getById(buildId, orgId);
        if (!build) throw new McpToolError("Build not found.");
        const steps = await buildStepsRepository.listByBuild(buildId);
        return { steps: steps.map(toBuildStepView) };
      }),
  );
}
