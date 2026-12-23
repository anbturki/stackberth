import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { createTemplateVersionInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { templateService } from "../../template.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTemplateVersionView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerPublishTemplateVersion(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "publish_template_version",
    {
      title: "Publish template version",
      description:
        "Publish a new version of a template in the active workspace. The spec is the blueprint installed when a project adds this version.",
      inputSchema: {
        templateId: z.string().min(1),
        ...createTemplateVersionInputSchema.shape,
      },
    },
    ({ templateId, ...input }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await templateService.createVersion(
          orgId,
          templateId,
          input,
        );
        return toTemplateVersionView(row);
      }),
  );
}
