import { OAUTH_ADVERTISED_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  type OAuthAccessToken,
  oAuthDiscoveryMetadata,
  oAuthProtectedResourceMetadata,
  withMcpAuth,
} from "better-auth/plugins";
import { auth } from "./index";

export type McpSession = OAuthAccessToken;

export const mcpProtectedResourceMetadata =
  oAuthProtectedResourceMetadata(auth);

const discovery = oAuthDiscoveryMetadata(auth);

// Better Auth hardcodes scopes_supported to OIDC base; patch to include the
// stackberth capability scopes from the same source of truth.
export async function mcpDiscoveryMetadata(
  request: Request,
): Promise<Response> {
  const res = await discovery(request);
  const body = (await res.json()) as Record<string, unknown>;
  body.scopes_supported = [...OAUTH_ADVERTISED_SCOPES];
  return new Response(JSON.stringify(body), {
    status: res.status,
    headers: res.headers,
  });
}

// Better Auth's getMcpSession validates token existence but not expiry, so
// enforce accessTokenExpiresAt here or an expired token would still authenticate.
function mcpUnauthorized(request: Request): Response {
  const challenge = `Bearer resource_metadata="${new URL(request.url).origin}/.well-known/oauth-protected-resource"`;
  return Response.json(
    {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32000, message: "Unauthorized: token expired" },
    },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": challenge,
        "Access-Control-Expose-Headers": "WWW-Authenticate",
      },
    },
  );
}

export function requireMcpAuth(
  handler: (
    request: Request,
    session: McpSession,
  ) => Response | Promise<Response>,
): (request: Request) => Promise<Response> {
  return withMcpAuth(auth, (request, session) => {
    if (new Date(session.accessTokenExpiresAt).getTime() <= Date.now()) {
      return mcpUnauthorized(request);
    }
    return handler(request, session);
  });
}
