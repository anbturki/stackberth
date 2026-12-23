import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { createCredentialSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { credentialService } from "../../credential.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toCredentialView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerCreateCredential(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "create_credential",
    {
      title: "Create credential",
      description:
        "Store a provider credential (GitHub / AWS / Cloudflare / Hetzner) in the active workspace. The payload is encrypted at rest and never returned; only its metadata is echoed back.",
      inputSchema: createCredentialSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await credentialService.create(orgId, input);
        return toCredentialView(row);
      }),
  );
}
