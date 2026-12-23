import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceRuntimeService } from "../../service-runtime.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetServiceMetrics(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_service_metrics",
    {
      title: "Get service metrics",
      description:
        "Live CPU + memory usage for a service, per running instance (e.g. cpu '15m', memory '64Mi'). Returns available=false when usage data isn't available yet. Scoped to the active workspace.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceRuntimeService.getServiceMetrics(serviceId, orgId);
      }),
  );
}
