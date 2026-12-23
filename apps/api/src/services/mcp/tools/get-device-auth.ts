import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  deviceAuthIntentsRepository,
  deviceCodesRepository,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpContext } from "../context";
import { McpToolError, runGuarded } from "./lib/guard";

export function registerGetDeviceAuth(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_device_auth",
    {
      title: "Get device-auth request",
      description:
        "Look up a pending device-authorization request by the user code the operator reads off install.sh, plus the host cluster it is bound to. Requires the admin capability.",
      inputSchema: { userCode: z.string().min(1) },
    },
    ({ userCode }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const cleanCode = userCode.replace(/-/g, "");
        const row = await deviceCodesRepository.getPendingByUserCode(cleanCode);
        if (!row) throw new McpToolError("No pending device-auth request.");
        const intent =
          await deviceAuthIntentsRepository.getByUserCode(cleanCode);
        const cluster = intent
          ? await hostClustersRepository.getById(intent.hostClusterId)
          : null;
        return {
          userCode: row.userCode,
          status: row.status,
          expiresAt: row.expiresAt,
          requestedRole: intent?.requestedRole ?? null,
          preflightSummary: intent?.preflightSummary ?? null,
          boundCluster: cluster
            ? {
                id: cluster.id,
                slug: cluster.slug,
                displayName: cluster.displayName,
                tenantId: cluster.tenantId,
                provider: cluster.provider,
                region: cluster.region,
                bootstrapState: cluster.bootstrapState,
              }
            : null,
        };
      }),
  );
}
