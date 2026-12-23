import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { installAddonInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { hostClusterAddonService } from "../../host-cluster-addon.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toHostClusterAddonView } from "./lib/shape";
import { parseInput } from "./lib/validate";

export function registerInstallAddon(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "install_addon",
    {
      title: "Install host cluster addon",
      description:
        "Install an OPTIONAL addon on a host cluster via a Helm-render + SSA Job in the target cluster. Returns the row in state=installing. Required components (cert-manager, metrics-server, cloudnative-pg, and zot when the cluster hosts its own registry) are installed automatically at bringup and cannot be installed here - this tool is for the opt-in extras only. Requires the admin capability.",
      inputSchema: {
        hostClusterId: z.string().min(1),
        ...installAddonInputSchema.shape,
      },
    },
    ({ hostClusterId, ...body }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const parsed = parseInput(installAddonInputSchema, body);
        const row = await hostClusterAddonService.install({
          hostClusterId,
          body: parsed,
        });
        return toHostClusterAddonView(row);
      }),
  );
}
