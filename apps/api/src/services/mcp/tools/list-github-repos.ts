import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { github } from "@aliturki/stackberth-core/clients";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { githubService } from "../../github.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerListGithubRepos(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_github_repos",
    {
      title: "List GitHub repos",
      description:
        "List the repositories a GitHub App installation can access, by credential id.",
      inputSchema: { installationId: z.string().min(1) },
    },
    ({ installationId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const resolved = await githubService.resolveInstallationId(
          orgId,
          installationId,
        );
        const repos = await github.listInstallationRepos(resolved);
        return { repos };
      }),
  );
}
