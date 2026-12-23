import type { GrantSet } from "@aliturki/stackberth-common/schemas";
import type { HostClusterRow } from "@aliturki/stackberth-db";

// What an entitlement adapter needs to resolve a tenant's metered grants: the
// tenant's active host cluster, which carries the plan tier (1:1 per tenant) the
// flat monthly allowance is keyed on.
export type EntitlementContext = {
  hostCluster: HostClusterRow;
};

// Resolves a tenant's metered-grant set (the LIMIT side of the Usage page).
// Adapters differ by where grants come from - the platform tier default today,
// reseller-defined catalogs later - exactly the plan-catalog axis. Callers
// depend on this interface, never a concrete adapter.
export interface EntitlementAdapter {
  resolveGrants(ctx: EntitlementContext): GrantSet;
}
