import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { templateInstanceService } from "../../template-instance.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toTemplateInstanceView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerDeleteTemplateInstance(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "delete_template_instance",
    {
      title: "Delete template instance",
      description:
        "Delete a template instance in the active workspace: tears down its workloads and detaches its injected env vars. Not reversible.",
      inputSchema: { templateInstanceId: z.string().min(1) },
    },
    ({ templateInstanceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await templateInstanceService.delete(
          orgId,
          templateInstanceId,
        );
        return toTemplateInstanceView(row);
      }),
  );
}
