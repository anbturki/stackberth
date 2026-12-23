import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceRuntimeService } from "../../service-runtime.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetServiceStatus(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_service_status",
    {
      title: "Get service status",
      description:
        "Get the live runtime status of a service: its running instances' health, readiness, and recent events.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceRuntimeService.getInstanceSnapshot(serviceId, orgId);
      }),
  );
}
