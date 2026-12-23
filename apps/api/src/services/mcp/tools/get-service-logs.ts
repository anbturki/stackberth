import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceRuntimeService } from "../../service-runtime.service";
import type { McpContext } from "../context";
import { McpToolError, runGuarded } from "./lib/guard";
import { clampLogLines } from "./lib/pagination";
import { requireWorkspace } from "./lib/workspace";

export function registerGetServiceLogs(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_service_logs",
    {
      title: "Get service logs",
      description:
        "Tail the runtime logs of a service's running instance in the active workspace (bounded snapshot, newest lines).",
      inputSchema: {
        serviceId: z.string().min(1),
        tailLines: z.number().int().positive().optional(),
      },
    },
    ({ serviceId, tailLines }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const result = await serviceRuntimeService.tailServiceLogs(
          serviceId,
          orgId,
          { tailLines: clampLogLines(tailLines) },
        );
        if (!result)
          throw new McpToolError(
            "No running instance for this service yet. Deploy it first, then retry.",
          );
        return result;
      }),
  );
}
