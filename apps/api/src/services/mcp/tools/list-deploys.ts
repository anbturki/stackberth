import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { serviceDeploysRepository } from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { clampLimit } from "./lib/pagination";
import { toDeployView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerListDeploys(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_deploys",
    {
      title: "List deploys",
      description:
        "List recent deploys for a service in the active workspace, newest first.",
      inputSchema: {
        serviceId: z.string().min(1),
        limit: z.number().int().positive().optional(),
      },
    },
    ({ serviceId, limit }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const rows = await serviceDeploysRepository.listForService(
          serviceId,
          orgId,
          clampLimit(limit),
        );
        return { deploys: rows.map(toDeployView) };
      }),
  );
}
