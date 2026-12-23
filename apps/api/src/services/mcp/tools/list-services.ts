import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceService } from "../../service.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerListServices(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_services",
    {
      title: "List services",
      description:
        "List the services of a project in the active workspace. Optionally filter by slug or include archived services.",
      inputSchema: {
        projectId: z.string().min(1),
        slug: z.string().optional(),
        includeArchived: z.boolean().optional(),
      },
    },
    ({ projectId, slug, includeArchived }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const services = await serviceService.list(orgId, projectId, {
          slug,
          includeArchived,
        });
        return { services };
      }),
  );
}
