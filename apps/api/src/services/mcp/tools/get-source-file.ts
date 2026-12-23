import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { serviceSourceService } from "../../service-source.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerGetSourceFile(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "get_source_file",
    {
      title: "Get source file",
      description:
        "Read one file from an app's connected source at a branch or commit. Binary and oversized files come back with no text and a `skipped` reason.",
      inputSchema: {
        serviceId: z.string().min(1),
        path: z.string().min(1),
        ref: z.string().min(1).optional(),
      },
    },
    ({ serviceId, path, ref }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return serviceSourceService.file(orgId, serviceId, path, ref);
      }),
  );
}
