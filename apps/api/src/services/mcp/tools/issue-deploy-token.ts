import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceBuildService } from "../../service-build.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerIssueDeployToken(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "issue_deploy_token",
    {
      title: "Issue deploy token",
      description:
        "Issue a per-service deploy token for CI to authenticate the build callback. The plaintext token is returned exactly once here; store it as the tenant repo's STACKBERTH_DEPLOY_TOKEN. Any prior active token is revoked.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceBuildService.issueDeployToken(orgId, serviceId);
      }),
  );
}
