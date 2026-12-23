import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceRuntimeService } from "../../service-runtime.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerRestartService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "restart_service",
    {
      title: "Restart service",
      description:
        "Restart a service by bouncing its running instances (they are recreated automatically). Does not rebuild or redeploy. Use to clear a stuck runtime, force a re-pull, or reconnect. No-op if the service has no running instances yet. Scoped to the active workspace.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceRuntimeService.restart(serviceId, orgId);
      }),
  );
}
