import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { managedServiceService } from "../../managed-service.service";
import type { McpContext } from "../context";
import { McpToolError, runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

// Write-gated on purpose: this is the one tool that returns live connection
// credentials (host/port/user/password/URL) for a managed service. Reads never
// expose them - list/get managed services curate the secret refs out - so a
// read-scoped token can never reach this. The plaintext comes from the K8s
// basic-auth Secret the provisioner wrote, not the managed_service row.
export function registerGetManagedServiceCredentials(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_managed_service_credentials",
    {
      title: "Get managed service credentials",
      description:
        "Return the live connection credentials for a managed service in the active workspace (host, port, user, password, connection URL). Write-scoped because it returns secrets. Fails if the service kind has no credentials or is not yet provisioned.",
      inputSchema: { managedServiceId: z.string().min(1) },
    },
    ({ managedServiceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const credentials = await managedServiceService.getCredentials(
          orgId,
          managedServiceId,
        );
        if (!credentials) {
          throw new McpToolError(
            "This managed service has no retrievable credentials (unsupported kind or not yet provisioned).",
          );
        }
        return credentials;
      }),
  );
}
