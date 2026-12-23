import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { buildJobsRepository } from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { clampLimit } from "./lib/pagination";
import { toBuildView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerListBuilds(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_builds",
    {
      title: "List builds",
      description:
        "List recent builds for a service in the active workspace, newest first.",
      inputSchema: {
        serviceId: z.string().min(1),
        limit: z.number().int().positive().optional(),
      },
    },
    ({ serviceId, limit }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const rows = await buildJobsRepository.listByService(serviceId, orgId, {
          limit: clampLimit(limit),
        });
        return { builds: rows.map(toBuildView) };
      }),
  );
}
