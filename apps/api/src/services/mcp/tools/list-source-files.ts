import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceSourceService } from "../../service-source.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerListSourceFiles(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "list_source_files",
    {
      title: "List source files",
      description:
        "List every file and directory in an app's connected source, at a branch or commit (defaults to the app's production branch).",
      inputSchema: {
        serviceId: z.string().min(1),
        ref: z.string().min(1).optional(),
      },
    },
    ({ serviceId, ref }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceSourceService.tree(orgId, serviceId, ref);
      }),
  );
}
