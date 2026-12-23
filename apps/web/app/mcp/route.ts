// The MCP transport is mounted at the api root (`/mcp`), outside `/api/*`, so the
// catch-all proxy does not cover it. Forward it to the api so a client pointed at
// ${origin}/mcp reaches the Streamable HTTP transport (all methods).

import { forwardToApi } from "@/lib/proxy-to-api";

export const GET = forwardToApi;
export const POST = forwardToApi;
export const DELETE = forwardToApi;
export const OPTIONS = forwardToApi;
export const HEAD = forwardToApi;
