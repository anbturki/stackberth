import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

export function ok(payload: unknown): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

// Raw driver/domain errors go to the server log; the client sees a generic line.
export function fail(message: string, cause?: unknown): CallToolResult {
  if (cause !== undefined) console.error(`[mcp] ${message}`, cause);
  return {
    content: [
      { type: "text", text: JSON.stringify({ error: message }, null, 2) },
    ],
    isError: true,
  };
}
