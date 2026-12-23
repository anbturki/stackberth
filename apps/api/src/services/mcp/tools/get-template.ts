import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { templateService } from "../../template.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetTemplate(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "get_template",
    {
      title: "Get template",
      description: "Get one template visible to the active workspace.",
      inputSchema: { templateId: z.string().min(1) },
    },
    ({ templateId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return templateService.getById(orgId, templateId);
      }),
  );
}
