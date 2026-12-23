import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { credentialService } from "../../credential.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toCredentialView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerListCredentials(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_credentials",
    {
      title: "List provider credentials",
      description:
        "List the active workspace's provider credentials as metadata only (label, kind, account, status). Secret payloads are never returned.",
      inputSchema: {},
    },
    () =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const rows = await credentialService.list(orgId);
        return { credentials: rows.map(toCredentialView) };
      }),
  );
}
