import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { DEPLOY_TRIGGER } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceDeployOrchestrator } from "../../service-deploy-orchestrator.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerDeployService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "deploy_service",
    {
      title: "Deploy service",
      description:
        "Deploy a service in the active workspace. dockerfile builds enqueue a build job; image services synthesize manifests from the stored imageRef. Optionally pin a commit or ship a freshly-uploaded archive. buildJob is null when no build is created.",
      inputSchema: {
        serviceId: z.string().min(1),
        commitSha: z.string().min(7).max(64).optional(),
        commitMessage: z.string().max(200).optional(),
        archiveKey: z.string().min(1).optional(),
      },
    },
    ({ serviceId, commitSha, commitMessage, archiveKey }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceDeployOrchestrator.trigger(orgId, serviceId, {
          commitSha,
          commitMessage,
          archiveKey,
          triggeredBy: DEPLOY_TRIGGER.MANUAL,
        });
      }),
  );
}
