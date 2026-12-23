// Host-scoped organization resolution. The org a user acts under is a function
// of the request's HOST tenant, never a trusted session field: a stale or
// cross-tenant activeOrganizationId must never scope another tenant's data.
// The pure selectHostOrg carries the correctness (unit-tested by smokes); the
// async resolveHostOrgId is the thin DB adapter the auth macro + session hook
// both call.

import { type MembershipRow, membersRepository } from "@aliturki/stackberth-db";

// Provisioning creator, re-exported here so server-side callers (session hook,
// seed) reach org resolution + creation through one server-only module.
export { createPersonalOrg } from "./hooks/personal-org";
export type { MembershipRow };

// Pick the user's org for the host tenant from their memberships. A preferred
// org (the session's activeOrganizationId) is honored ONLY if it belongs to
// the host tenant - otherwise it's ignored and the field self-heals. Never
// returns an org from a different tenant. Deterministic when no valid preference.
export function selectHostOrg(
  memberships: readonly MembershipRow[],
  hostTenantId: string,
  preferredOrgId?: string | null,
): string | null {
  const hostOrgs = memberships
    .filter((m) => m.orgTenantId === hostTenantId)
    .map((m) => m.organizationId);
  if (hostOrgs.length === 0) return null;
  if (preferredOrgId && hostOrgs.includes(preferredOrgId))
    return preferredOrgId;
  return [...hostOrgs].sort()[0] ?? null;
}

// Whether a user with no org on this host may have one auto-provisioned.
// Gated per-tenant: false = operator/invite-only, true = open self-serve.
export function mayProvisionOrg(allowSelfServeSignup: boolean): boolean {
  return allowSelfServeSignup;
}

// The user's org id on a host tenant, or null if they have no membership there.
// One indexed query + the pure selector. Callers treat null as "no access".
export async function resolveHostOrgId(
  userId: string,
  hostTenantId: string,
  preferredOrgId?: string | null,
): Promise<string | null> {
  const memberships = await membersRepository.findOrgsForUserInTenant(
    userId,
    hostTenantId,
  );
  return selectHostOrg(memberships, hostTenantId, preferredOrgId);
}
