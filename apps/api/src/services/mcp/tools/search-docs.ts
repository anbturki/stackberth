import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpContext } from "../context";
import { docsSource } from "../docs";
import { runGuarded } from "./lib/guard";
import { clampLimit } from "./lib/pagination";

export function registerSearchDocs(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "search_docs",
    {
      title: "Search docs",
      description:
        "Full-text search the platform documentation. Returns matching docs with a snippet; read the full doc via its docs:// resource.",
      inputSchema: {
        query: z.string().min(1),
        limit: z.number().int().positive().optional(),
      },
    },
    ({ query, limit }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const results = await docsSource.search(query, clampLimit(limit));
        return { results };
      }),
  );
}
