import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { hostClusterAddonService } from "../../host-cluster-addon.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toHostClusterAddonView } from "./lib/shape";

export function registerUninstallAddon(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "uninstall_addon",
    {
      title: "Uninstall host cluster addon",
      description:
        "Uninstall an OPTIONAL addon: applies a Job that deletes the release by label, then soft-deletes the row on success. Required components (cert-manager, metrics-server, cloudnative-pg, and zot when the cluster hosts its own registry) are locked and cannot be uninstalled. Requires the admin capability.",
      inputSchema: {
        hostClusterId: z.string().min(1),
        addonId: z.string().min(1),
      },
    },
    ({ hostClusterId, addonId }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const row = await hostClusterAddonService.uninstall(
          hostClusterId,
          addonId,
        );
        return toHostClusterAddonView(row);
      }),
  );
}
