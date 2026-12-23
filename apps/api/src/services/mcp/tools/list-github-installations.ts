import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { githubService } from "../../github.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toCredentialView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerListGithubInstallations(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_github_installations",
    {
      title: "List GitHub installations",
      description:
        "List the GitHub App installations connected to the active workspace. The numeric installation id is never returned; use the credential id to list repos or branches.",
      inputSchema: {},
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const rows = await githubService.listForOrg(orgId);
        return { installations: rows.map(toCredentialView) };
      }),
  );
}
