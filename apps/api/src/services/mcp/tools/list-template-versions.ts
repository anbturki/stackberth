import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { templateService } from "../../template.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTemplateVersionView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerListTemplateVersions(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_template_versions",
    {
      title: "List template versions",
      description:
        "List the published versions of a template visible to the active workspace.",
      inputSchema: { templateId: z.string().min(1) },
    },
    ({ templateId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const rows = await templateService.listVersions(orgId, templateId);
        return { versions: rows.map(toTemplateVersionView) };
      }),
  );
}
