import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { createTemplateInstanceInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { templateInstanceService } from "../../template-instance.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTemplateInstanceView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerInstallTemplate(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "install_template",
    {
      title: "Install template",
      description:
        "Install a template version into a project in the active workspace, creating a template instance. The slug is the per-project handle you reference; provisioning runs in the background.",
      inputSchema: createTemplateInstanceInputSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await templateInstanceService.create(orgId, input);
        return toTemplateInstanceView(row);
      }),
  );
}
