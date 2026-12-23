import {
  PLATFORM_ADMIN_ROLE,
  TENANT_BRAND_HEADER,
  TENANT_ID_HEADER,
  TENANT_SLUG_HEADER,
} from "@aliturki/stackberth-common/constants";
import {
  adminClient,
  emailOTPClient,
  organizationClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { config } from "@/lib/config";

// Better Auth client. Mirrors the plugin set in @aliturki/stackberth-auth (organization +
// admin). baseURL points at the api - Better Auth handler is mounted at
// /api/auth/*.
//
// adminClient exposes:
//   - session.user.role (typed)
//   - authClient.admin.* helpers (listUsers, banUser, impersonate, etc.)
//   - authClient.admin.checkRolePermission for sync gating
export const authClient = createAuthClient({
  baseURL: config.api.url,
  plugins: [organizationClient(), adminClient(), emailOTPClient()],
});

export const { signIn, signUp, signOut, useSession } = authClient;
export const organization = authClient.organization;

// The tenant headers are stamped by the api from a server-side host lookup, so
// anything arriving on an inbound request is client-supplied and spoofable.
// This is the one place web forwards inbound headers across to the api, which
// makes it the trust boundary: strip them here rather than in a proxy/middleware
// that would also have to run on requests that never get forwarded.
function withoutSpoofableTenantHeaders(incoming: Headers): Headers {
  const forwarded = new Headers(incoming);
  forwarded.delete(TENANT_ID_HEADER);
  forwarded.delete(TENANT_SLUG_HEADER);
  forwarded.delete(TENANT_BRAND_HEADER);
  return forwarded;
}

// Server-side helper: hydrate session + active org in one round-trip from a
// server component. Pass the incoming Next request headers so the auth cookie
// travels through. Treats network failures (api down / unreachable) as an
// unauthenticated state instead of throwing - the web app then renders the
// auth landing rather than 500ing.
export async function getSessionWithOrg(requestHeaders: Headers) {
  const fetchOptions = {
    headers: withoutSpoofableTenantHeaders(requestHeaders),
  };

  try {
    const [sessionResult, orgResult] = await Promise.all([
      authClient.getSession({ fetchOptions }),
      authClient.organization.getFullOrganization({ fetchOptions }),
    ]);
    return {
      session: sessionResult.data,
      organization: orgResult.data,
    };
  } catch {
    return { session: null, organization: null };
  }
}

// Convenience: server-side platform-admin check. Returns false if no
// session or role missing.
export async function isPlatformAdmin(
  requestHeaders: Headers,
): Promise<boolean> {
  const { session } = await getSessionWithOrg(requestHeaders);
  return session?.user?.role === PLATFORM_ADMIN_ROLE;
}
