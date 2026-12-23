import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { createTemplateInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { templateService } from "../../template.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerCreateTemplate(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "create_template",
    {
      title: "Create template",
      description:
        "Create a template in the active workspace. A template is a reusable service/addon blueprint; publish versions against it with publish_template_version before it can be installed.",
      inputSchema: createTemplateInputSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return templateService.create(orgId, ctx.userId, input);
      }),
  );
}
