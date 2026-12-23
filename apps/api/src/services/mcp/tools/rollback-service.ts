import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { DEPLOY_TRIGGER } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceDeployOrchestrator } from "../../service-deploy-orchestrator.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerRollbackService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "rollback_service",
    {
      title: "Rollback service",
      description:
        "Roll a service back to a prior successful build's image and re-apply (no rebuild). Pass buildId to target a specific build (list_builds); omit it to roll back to the release before the one currently live. Scoped to the active workspace.",
      inputSchema: {
        serviceId: z.string().min(1),
        buildId: z.string().optional(),
      },
    },
    ({ serviceId, buildId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceDeployOrchestrator.rollback(orgId, serviceId, {
          buildId,
          triggeredBy: DEPLOY_TRIGGER.MANUAL,
        });
      }),
  );
}
