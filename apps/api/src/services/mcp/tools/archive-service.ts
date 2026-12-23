import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceService } from "../../service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerArchiveService(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "archive_service",
    {
      title: "Archive service",
      description:
        "Archive a service in the active workspace (soft delete; reversible). Also hides the service from the default list.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceService.archive(orgId, serviceId);
      }),
  );
}
