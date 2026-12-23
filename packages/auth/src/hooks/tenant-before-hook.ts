import { TENANT_ID_HEADER } from "@aliturki/stackberth-common/constants";
import { redirectUriSchema } from "@aliturki/stackberth-common/schemas";
import type { AuthContext } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { z } from "zod";
import * as tenantSvc from "../tenant";

const MCP_AUTHORIZE_PATH = "/mcp/authorize";
const MCP_TOKEN_PATH = "/mcp/token";
const CONSENT_PROMPT = "consent";

const AUTH_ENTRY_PATHS = new Set([
  "/sign-up/email",
  "/sign-up",
  "/sign-up/social",
  "/sign-in/email",
  "/sign-in",
  "/sign-in/social",
]);

const tokenRequestSchema = z.object({ code: z.string().optional() });
const pendingCodeSchema = z.object({ requireConsent: z.literal(true) });

async function isAwaitingConsent(ctx: {
  body?: unknown;
  context: AuthContext;
}): Promise<boolean> {
  const body =
    ctx.body instanceof FormData
      ? Object.fromEntries(ctx.body.entries())
      : ctx.body;
  const request = tokenRequestSchema.safeParse(body);
  // The plugin stringifies whatever it gets, so a code wrapped in a list would
  // pass here unseen and still be exchanged there.
  if (!request.success) {
    throw new APIError("BAD_REQUEST", {
      error: "invalid_request",
      error_description: "code must be a string",
    });
  }
  const { code } = request.data;
  if (!code) return false;
  const row = await ctx.context.internalAdapter.findVerificationValue(code);
  if (!row) return false;
  return pendingCodeSchema.safeParse(JSON.parse(row.value)).success;
}

// Resolve the request's host tenant and stamp it on TENANT_ID_HEADER so
// downstream hooks (user-create origin tenant, session-create org provisioning)
// read it without re-resolving by host. Access is NOT decided here: a global
// user may sign in on any host. Which org they act under is resolved per host
// tenant at session-create and re-validated in the read-time auth macro.
export const tenantBeforeHook = createAuthMiddleware(async (ctx) => {
  if (!ctx.headers) return;
  const host =
    ctx.headers.get("x-forwarded-host") ?? ctx.headers.get("host") ?? null;
  // Unknown hosts fall back to the built-in platform tenant so the console is
  // always reachable for sign-in.
  const row =
    (await tenantSvc.resolveTenantByHost(host)) ??
    (await tenantSvc.getPlatformTenant());
  if (row) ctx.headers.set(TENANT_ID_HEADER, row.id);

  // Guard the auth entry points against a host that maps to no tenant at all.
  if (AUTH_ENTRY_PATHS.has(ctx.path) && !row) {
    throw new APIError("BAD_REQUEST", { message: "unknown tenant host" });
  }

  // Clients register themselves, and the plugin only asks for consent when the
  // caller sends prompt=consent. Never let the caller decide that.
  if (ctx.path === MCP_AUTHORIZE_PATH) {
    // The plugin stores redirect addresses joined by commas, so one address
    // containing a comma can hide a second one from its registration check.
    if (!redirectUriSchema.safeParse(ctx.query?.redirect_uri).success) {
      throw new APIError("BAD_REQUEST", { message: "Invalid redirect URI" });
    }
    return { context: { query: { ...ctx.query, prompt: CONSENT_PROMPT } } };
  }

  // The plugin's token endpoint does not look at the pending-consent flag, so a
  // code the user has not approved yet would be exchangeable.
  if (ctx.path === MCP_TOKEN_PATH && (await isAwaitingConsent(ctx))) {
    throw new APIError("UNAUTHORIZED", {
      error: "invalid_grant",
      error_description: "invalid code",
    });
  }
});
