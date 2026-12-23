import { defaultGrantsForPlan } from "@aliturki/stackberth-common/schemas";
import type { EntitlementAdapter } from "./types";

// Platform-default adapter: grants are the tier's flat monthly allowance
// (TIER_MONTHLY_ALLOWANCE), decoupled from the per-app size ceiling - no stored
// grant rows. A tier with no allowance (paid/custom, or an unsized tier) yields
// no grants, so every meter is uncapped rather than hard-failing the Usage page;
// the enforcement/quota path still surfaces an unsized tier loudly. A reseller
// override composes on top later (additive).
export const platformDefaultEntitlement: EntitlementAdapter = {
  resolveGrants({ hostCluster }) {
    return defaultGrantsForPlan(hostCluster.tier);
  },
};
