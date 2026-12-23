import type { ResolvedNamespacePlan } from "@aliturki/stackberth-common/schemas";
import type { HostClusterRow } from "@aliturki/stackberth-db";

export type PlanCatalogContext = { hostCluster: HostClusterRow };

// Resolves a tenant's namespace resource envelope. Adapters differ by where the
// plan is sourced (platform tier defaults today; reseller catalog rows later);
// callers depend on this interface, never a concrete adapter.
export interface PlanCatalogAdapter {
  resolve(ctx: PlanCatalogContext): ResolvedNamespacePlan;
}
