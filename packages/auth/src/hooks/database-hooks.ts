import { TENANT_ID_HEADER } from "@aliturki/stackberth-common/constants";
import {
  ADVISORY_LOCK_KEYS,
  getDb,
  tenantsRepository,
  withBlockingAdvisoryLock,
} from "@aliturki/stackberth-db";
import { user as schemaUser } from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";
import { mayProvisionOrg, resolveHostOrgId } from "../org-resolution";
import { createPersonalOrg } from "./personal-org";

// The user's org on the host tenant. Provisions a personal org only when the
// tenant allows self-serve; otherwise returns null when the user has no
// membership there (operator/invite-only tenant), and the read-time auth macro
// denies access. The advisory lock + tenant-scoped recheck keep the
// one-personal-org-per-(user, tenant) invariant under concurrent sessions.
async function ensureOrgForTenant(
  userId: string,
  hostTenantId: string,
): Promise<string | null> {
  const existing = await resolveHostOrgId(userId, hostTenantId);
  if (existing) return existing;

  const tenant = await tenantsRepository.getById(hostTenantId);
  if (!tenant || !mayProvisionOrg(tenant.allowSelfServeSignup)) return null;

  return withBlockingAdvisoryLock(
    ADVISORY_LOCK_KEYS.USER_PERSONAL_ORG_INIT,
    async () => {
      const recheck = await resolveHostOrgId(userId, hostTenantId);
      if (recheck) return recheck;
      const db = getDb();
      const [u] = await db
        .select({ name: schemaUser.name, email: schemaUser.email })
        .from(schemaUser)
        .where(eq(schemaUser.id, userId))
        .limit(1);
      if (!u) return null;
      return createPersonalOrg({
        userId,
        name: u.name,
        email: u.email,
        tenantId: hostTenantId,
      });
    },
  );
}

type SessionData = {
  userId: string;
  activeOrganizationId?: string | null;
};

export const sessionCreateBefore = async (
  sessionData: SessionData,
  context?: { headers?: Headers | null } | null,
) => {
  const hostTenantId = context?.headers?.get(TENANT_ID_HEADER);
  // Non-tenant auth path (no host resolved): leave the session untouched; the
  // read-time auth macro re-resolves and enforces the org per host.
  if (!hostTenantId) return;
  const orgId = await ensureOrgForTenant(sessionData.userId, hostTenantId);
  // Always overwrite: a session created on tenant B must never inherit tenant
  // A's active org. null when gated with no membership - the macro then denies.
  return { data: { ...sessionData, activeOrganizationId: orgId } };
};
