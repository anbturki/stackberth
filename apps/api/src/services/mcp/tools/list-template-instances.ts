import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { templateInstanceService } from "../../template-instance.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTemplateInstanceView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerListTemplateInstances(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_template_instances",
    {
      title: "List template instances",
      description:
        "List the installed template instances of a project in the active workspace.",
      inputSchema: { projectId: z.string().min(1) },
    },
    ({ projectId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const rows = await templateInstanceService.listByProject(
          orgId,
          projectId,
        );
        return { instances: rows.map(toTemplateInstanceView) };
      }),
  );
}
