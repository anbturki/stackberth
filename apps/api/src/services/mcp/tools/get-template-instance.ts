import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { templateInstanceService } from "../../template-instance.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTemplateInstanceView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerGetTemplateInstance(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_template_instance",
    {
      title: "Get template instance",
      description:
        "Get one installed template instance in the active workspace.",
      inputSchema: { instanceId: z.string().min(1) },
    },
    ({ instanceId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await templateInstanceService.getById(orgId, instanceId);
        return toTemplateInstanceView(row);
      }),
  );
}
