import {
  mcpDiscoveryMetadata,
  mcpProtectedResourceMetadata,
  requireMcpAuth,
} from "@aliturki/stackberth-auth/mcp";
import { Elysia } from "elysia";
import { handleMcpRequest } from "../services/mcp";

const handleMcp = requireMcpAuth(handleMcpRequest);

// Clients probe `/.well-known/*` at the origin root. RFC 9728 puts the resource's
// own path after the well-known name, and older clients leave it out.
// `parse: "none"`: the MCP transport reads the raw Request body itself.
export const mcpRoute = new Elysia({ tags: ["mcp"] })
  .all("/mcp", ({ request }) => handleMcp(request), {
    parse: "none",
    detail: { hide: true },
  })
  .get(
    "/.well-known/oauth-protected-resource",
    () => mcpProtectedResourceMetadata(),
    { detail: { hide: true } },
  )
  .get(
    "/.well-known/oauth-protected-resource/mcp",
    () => mcpProtectedResourceMetadata(),
    { detail: { hide: true } },
  )
  .get(
    "/.well-known/oauth-authorization-server",
    () => mcpDiscoveryMetadata(),
    { detail: { hide: true } },
  );
