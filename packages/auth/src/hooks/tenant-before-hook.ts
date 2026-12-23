import { TENANT_ID_HEADER } from "@aliturki/stackberth-common/constants";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { mcpResource } from "../config/public-origin";
import * as tenantSvc from "../tenant";

const OAUTH_AUTHORIZE_PATH = "/oauth2/authorize";
const CONSENT_PROMPT = "consent";

const AUTH_ENTRY_PATHS = new Set([
  "/sign-up/email",
  "/sign-up",
  "/sign-up/social",
  "/sign-in/email",
  "/sign-in",
  "/sign-in/social",
]);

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

  if (ctx.path !== OAUTH_AUTHORIZE_PATH) return;
  // Ask every time: anything on the user's computer can reuse the id of an app
  // they allowed before. Apps that do not name a resource would otherwise get a
  // token /mcp cannot accept.
  const enforced = { prompt: CONSENT_PROMPT };
  if (ctx.method === "POST") {
    return {
      context: { body: { resource: mcpResource, ...ctx.body, ...enforced } },
    };
  }
  return {
    context: { query: { resource: mcpResource, ...ctx.query, ...enforced } },
  };
});
