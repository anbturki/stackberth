import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { createDpopReplayStore } from "better-auth/oauth2";
import { z } from "zod";
import { mcpIssuer, mcpResource } from "./config/public-origin";
import { auth } from "./index";

const DEFAULT_API_PORT = "3601";

// The public address may not be reachable from inside the api container.
const jwksUrl = `http://127.0.0.1:${process.env.PORT ?? DEFAULT_API_PORT}/api/auth/jwks`;

const accessTokenSchema = z
  .object({ sub: z.string().min(1), scope: z.string().default("") })
  .transform(({ sub, scope }) => ({ userId: sub, scopes: scope }));

const accountSchema = z.object({
  banned: z.boolean().nullish(),
  banExpires: z.date().nullish(),
});

export type McpSession = z.infer<typeof accessTokenSchema>;

export function mcpProtectedResourceMetadata(): Promise<Response> {
  return auth.handler(
    new Request(`${mcpIssuer}/.well-known/oauth-protected-resource`),
  );
}

export function mcpDiscoveryMetadata(): Promise<Response> {
  return auth.handler(
    new Request(`${mcpIssuer}/.well-known/oauth-authorization-server`),
  );
}

export async function isSignedConsentQuery(query: string): Promise<boolean> {
  const { secret } = await auth.$context;
  return verifyOAuthQueryParams(query, secret);
}

// A signed token outlives the account it was issued for, so look at the account
// on every call.
async function isActiveUser(userId: string): Promise<boolean> {
  const { internalAdapter } = await auth.$context;
  const account = accountSchema.safeParse(
    await internalAdapter.findUserById(userId),
  );
  if (!account.success) return false;
  const { banned, banExpires } = account.data;
  if (!banned) return true;
  return banExpires ? banExpires < new Date() : false;
}

function invalidToken(): Response {
  const metadata = `${mcpIssuer}/.well-known/oauth-protected-resource/mcp`;
  return new Response(null, {
    status: 401,
    headers: {
      "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${metadata}"`,
    },
  });
}

export function requireMcpAuth(
  handler: (
    request: Request,
    session: McpSession,
  ) => Response | Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const { internalAdapter } = await auth.$context;
    const protectedHandler = createMcpProtectedRequestHandler(
      {
        issuer: mcpIssuer,
        audience: mcpResource,
        jwksUrl,
        jwtVerifyOptions: { requiredClaims: ["azp"] },
        dpop: { replayStore: createDpopReplayStore(internalAdapter) },
      },
      async (verified, claims) => {
        const session = accessTokenSchema.parse(claims);
        if (!(await isActiveUser(session.userId))) return invalidToken();
        return handler(verified, session);
      },
    );
    return protectedHandler(request);
  };
}
