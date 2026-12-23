// Elysia auth macro. Opt-in per route via `{ auth: true }` in route
// options. Handlers destructure `{ orgId, user, session }` from typed
// context. Short-circuits with HTTP 401 / 400 / 403 via Elysia's lifecycle.
//
// Why macro vs `.resolve()`: Elysia 1.4's `.resolve()` chain loses
// augmented types when an earlier route has a body schema containing a
// zod discriminatedUnion (e.g. credentialPayloadSchema). Macros
// propagate types per-route via the options bag and survive that.

import { auth as betterAuth } from "@aliturki/stackberth-auth";
import { resolveHostOrgId } from "@aliturki/stackberth-auth/org-resolution";
import * as tenantSvc from "@aliturki/stackberth-auth/tenant";
import { Elysia } from "elysia";

// Resolve the tenant the request's host belongs to (resolver LRU-caches the
// row, so this is near-free). Platform fallback so bare/unknown hosts map to
// the platform tenant rather than failing open.
async function resolveHostTenant(headers: Headers) {
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  return (
    (await tenantSvc.resolveTenantByHost(host)) ??
    (await tenantSvc.getPlatformTenant())
  );
}

export const authPlugin = new Elysia({ name: "auth-plugin" }).macro("auth", {
  async resolve({ request, status }) {
    const session = await betterAuth.api.getSession({
      headers: request.headers,
    });
    if (!session) return status(401, { error: "unauthenticated" });

    // Structural tenant isolation: orgId is the user's org that belongs to the
    // HOST tenant - never the trusted session.activeOrganizationId, which a
    // client can point at a cross-tenant org (Better Auth set-active checks
    // membership, not tenant). The stored value is passed only as a preference
    // and kept solely when it too is a host-tenant org (self-healing). Admins
    // are scoped like everyone here; cross-tenant work is under /admin/*.
    const hostTenant = await resolveHostTenant(request.headers);
    if (!hostTenant) return status(403, { error: "tenant mismatch" });
    const orgId = await resolveHostOrgId(
      session.user.id,
      hostTenant.id,
      session.session.activeOrganizationId,
    );
    if (!orgId) return status(403, { error: "no access on this tenant" });

    return {
      session: session.session,
      user: session.user,
      orgId,
      hostTenantId: hostTenant.id,
    };
  },
});

// Session gate for device-flow agents (install.sh / join.sh) that have a valid
// session but no active organization, so the `auth` macro's org requirement
// can't apply. Opt-in per route via `{ requireSession: true }`; handlers
// destructure `{ userId }`.
export const sessionPlugin = new Elysia({
  name: "session-plugin",
}).macro("requireSession", {
  async resolve({ request, status }) {
    const session = await betterAuth.api.getSession({
      headers: request.headers,
    });
    if (!session) return status(401, { error: "unauthenticated" });
    return { userId: session.user.id };
  },
});
