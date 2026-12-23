import { resolveNamespacePlanSafe } from "@aliturki/stackberth-common/schemas";
import { ConflictError } from "../../lib/errors";
import type { PlanCatalogAdapter } from "./types";

// Raised when a cluster's tier has no sizing profile (TIER_SPECS null, e.g.
// dedicated). Enforcement/quota paths surface it as a 409; the Usage/entitlement
// path never resolves the plan here, so an unsized tier just reads as uncapped.
const TIER_UNSIZED_ERROR_CODE = "plan_catalog.tier_unsized";

// The plan is the cluster's tier (TIER_SPECS) deep-merged with
// the admin resourceOverrides. One cluster per tenant, so host_cluster.tier is
// the platform default for that tenant.
export const platformDefaultPlanCatalog: PlanCatalogAdapter = {
  resolve({ hostCluster }) {
    const plan = resolveNamespacePlanSafe(
      hostCluster.tier,
      hostCluster.resourceOverrides,
    );
    // The setter refuses unsized tiers (dedicated), so this only fires if a row
    // was written around the API (seed/direct DDL). Fail typed, not a bare 500.
    if (!plan) {
      throw new ConflictError(
        `tier '${hostCluster.tier}' has no sizing profile yet`,
        TIER_UNSIZED_ERROR_CODE,
      );
    }
    return plan;
  },
};
