// RFC 8414 / 9728 OAuth discovery metadata (oauth-authorization-server,
// oauth-protected-resource) is served by the api at the origin root, outside
// /api/*. MCP clients fetch these root well-known paths during the handshake, so
// forward them to the api.

import { forwardToApi } from "@/lib/proxy-to-api";

export const GET = forwardToApi;
export const HEAD = forwardToApi;
