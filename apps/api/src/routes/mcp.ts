import {
  mcpDiscoveryMetadata,
  mcpProtectedResourceMetadata,
  requireMcpAuth,
} from "@aliturki/stackberth-auth/mcp";
import { Elysia } from "elysia";
import { handleMcpRequest } from "../services/mcp";

const handleMcp = requireMcpAuth(handleMcpRequest);

// RFC 8414/9728 clients probe `/.well-known/*` at the origin root; Better Auth
// only serves them under `/api/auth/.well-known/*`, so re-expose here.
// `parse: "none"`: the MCP transport reads the raw Request body itself.
export const mcpRoute = new Elysia({ tags: ["mcp"] })
  .all("/mcp", ({ request }) => handleMcp(request), {
    parse: "none",
    detail: { hide: true },
  })
  .get(
    "/.well-known/oauth-protected-resource",
    ({ request }) => mcpProtectedResourceMetadata(request),
    { detail: { hide: true } },
  )
  .get(
    "/.well-known/oauth-authorization-server",
    ({ request }) => mcpDiscoveryMetadata(request),
    { detail: { hide: true } },
  );
