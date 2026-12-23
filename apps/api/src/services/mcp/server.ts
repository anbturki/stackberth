import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpContext } from "./context";
import { registerDocsResources } from "./docs";
import { registerAllTools } from "./tools";

export const MCP_SERVER_INFO = {
  name: "stackberth",
  version: "0.1.0",
} as const;

export function buildMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer(MCP_SERVER_INFO);
  registerAllTools(server, ctx);
  registerDocsResources(server);
  return server;
}
