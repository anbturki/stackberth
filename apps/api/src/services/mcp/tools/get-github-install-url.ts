import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { githubService } from "../../github.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetGithubInstallUrl(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_github_install_url",
    {
      title: "Get GitHub install URL",
      description:
        "Get a signed GitHub App installation URL for the active workspace. Open it to connect a repository; the callback stores the resulting installation as a credential. Optionally bind the install to a cluster.",
      inputSchema: {
        clusterId: z.string().optional(),
        redirectPath: z.string().optional(),
      },
    },
    ({ clusterId, redirectPath }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const url = await githubService.getInstallUrl(orgId, ctx.userId, {
          clusterId,
          redirectPath,
        });
        return { url };
      }),
  );
}
