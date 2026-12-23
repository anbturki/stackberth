import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { github } from "@aliturki/stackberth-core/clients";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { githubService } from "../../github.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerListGithubBranches(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_github_branches",
    {
      title: "List GitHub branches",
      description:
        "List the branches of a repo accessible to a GitHub App installation, by credential id.",
      inputSchema: {
        installationId: z.string().min(1),
        owner: z.string().min(1),
        repo: z.string().min(1),
      },
    },
    ({ installationId, owner, repo }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const resolved = await githubService.resolveInstallationId(
          orgId,
          installationId,
        );
        const branches = await github.listRepoBranches(resolved, owner, repo);
        return { branches };
      }),
  );
}
