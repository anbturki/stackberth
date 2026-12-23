import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceService } from "../../service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetService(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "get_service",
    {
      title: "Get service",
      description:
        "Get one service in the active workspace: config, source, build, and exposure settings, plus its public URL/hostname (public services only), latest deploy status, and runtime rollup. For live instance state use get_service_status.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceService.getDetail(orgId, serviceId);
      }),
  );
}
