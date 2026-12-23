import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { upgradeTemplateInstanceInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { templateInstanceService } from "../../template-instance.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTemplateInstanceView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerUpgradeTemplateInstance(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "upgrade_template_instance",
    {
      title: "Upgrade template instance",
      description:
        "Upgrade a template instance in the active workspace to a different version of the same template. Re-synthesizes and re-applies its workloads.",
      inputSchema: {
        templateInstanceId: z.string().min(1),
        ...upgradeTemplateInstanceInputSchema.shape,
      },
    },
    ({ templateInstanceId, ...input }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await templateInstanceService.upgrade(
          orgId,
          templateInstanceId,
          input,
        );
        return toTemplateInstanceView(row);
      }),
  );
}
