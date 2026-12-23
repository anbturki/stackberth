import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { DEPLOY_TRIGGER } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceDeployOrchestrator } from "../../service-deploy-orchestrator.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerRedeployService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "redeploy_service",
    {
      title: "Redeploy service",
      description:
        "Redeploy a service without rebuilding: re-applies manifests + env using the last successful build's image. Fails if the service has no built image yet.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        await serviceDeployOrchestrator.redeploy(orgId, serviceId, {
          triggeredBy: DEPLOY_TRIGGER.MANUAL,
        });
        return { redeployed: true, serviceId };
      }),
  );
}
