import type { McpSession } from "@aliturki/stackberth-auth/mcp";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { resolveMcpContext } from "./context";
import { buildMcpServer } from "./server";

// Fresh transport + server per request (stateless); enableJsonResponse avoids SSE.
export async function handleMcpRequest(
  request: Request,
  session: McpSession,
): Promise<Response> {
  const ctx = await resolveMcpContext(session);
  const server = buildMcpServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  server.close().catch(() => {});
  return response;
}
