import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { credentialService } from "../../credential.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerDeleteCredential(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "delete_credential",
    {
      title: "Delete credential",
      description:
        "Delete a stored provider credential in the active workspace. Adapters that referenced it will fail until a replacement is connected.",
      inputSchema: { credentialId: z.string().min(1) },
    },
    ({ credentialId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        await credentialService.remove(orgId, credentialId);
        return { deleted: true, credentialId };
      }),
  );
}
