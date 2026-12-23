import { z } from "zod";
import {
  GRANT_ENFORCEMENTS,
  GRANT_RESET_PERIODS,
  type GrantEnforcement,
  type GrantResetPeriod,
  METER_KIND,
  METER_KINDS,
} from "../constants";
import { CLUSTER_TIER, type ClusterTier } from "./cluster";

// A metered entitlement grant: the allowance for one meter kind over a reset
// period (OpenMeter's grant shape). `allowance` is in the
// meter's canonical unit (METER_KIND_UNITS) - unit is intrinsic to the kind, not
// stored here. Grants are the LIMIT side of the Usage page; the platform ships a
// per-tier default set (from host_cluster.tier), reseller overrides land later
// as a pure add. Only metered grants exist today; boolean/static ride the same
// port when the deploy path enforces them (ENTITLEMENT_TYPES).
export const meteredGrantSchema = z.object({
  meterKind: z.enum(METER_KINDS),
  allowance: z.number().nonnegative(),
  resetPeriod: z.enum(GRANT_RESET_PERIODS),
  // Carry the running overage across a reset instead of zeroing it (OpenMeter's
  // preserveOverageAtReset). Default false: each window starts clean.
  preserveOverageAtReset: z.boolean(),
  enforcement: z.enum(GRANT_ENFORCEMENTS),
});
export type MeteredGrant = z.infer<typeof meteredGrantSchema>;

// A subject's full metered-grant set, at most one per meter kind. A meter kind
// absent from the set is uncapped (no limit shown, status always ok).
export const grantSetSchema = z
  .array(meteredGrantSchema)
  .refine(
    (grants) => new Set(grants.map((g) => g.meterKind)).size === grants.length,
    { message: "duplicate meterKind in grant set" },
  );
export type GrantSet = z.infer<typeof grantSetSchema>;

const DEFAULT_GRANT_RESET_PERIOD: GrantResetPeriod = "month";
const DEFAULT_GRANT_ENFORCEMENT: GrantEnforcement = "soft";

// Decimal GB, matching how byte-hours render on the Usage page (1 GB = 1e9 B).
const BYTES_PER_GB = 1_000_000_000;

export type TierAllowance = {
  computeVcpuHours: number;
  memoryGbHours: number;
};

// Metered monthly allowance per plan tier, DECOUPLED from the per-app size
// ceiling (TIER_SPECS): the ceiling caps how big one app may be; this caps a
// workspace's total reserved usage per reset window. `null` = no metered cap
// (paid/custom tiers bill per use, no free allowance). hobby is the free tier;
// its number is free-tier-shaped - about one always-on 1 vCPU / 2 GB app, in the
// spirit of the industry "750 free hours" - not ceiling x month. Single tunable
// source of truth; a reseller override lands later as a pure add.
export const TIER_MONTHLY_ALLOWANCE: Record<ClusterTier, TierAllowance | null> =
  {
    [CLUSTER_TIER.HOBBY]: { computeVcpuHours: 750, memoryGbHours: 1500 },
    [CLUSTER_TIER.PRO]: null,
    [CLUSTER_TIER.DEDICATED]: null,
  };

// Platform-default metered grants for a plan tier: a flat per-window budget from
// TIER_MONTHLY_ALLOWANCE (resetPeriod month). A tier with no allowance returns no
// grants, so every meter is uncapped (billed per use). build-minutes/egress/
// object-storage have no allowance basis, so they stay uncapped even on the free
// tier until a stored override adds them.
export function defaultGrantsForPlan(tier: ClusterTier): GrantSet {
  const allowance = TIER_MONTHLY_ALLOWANCE[tier];
  if (!allowance) return [];
  const shared = {
    resetPeriod: DEFAULT_GRANT_RESET_PERIOD,
    preserveOverageAtReset: false,
    enforcement: DEFAULT_GRANT_ENFORCEMENT,
  };
  return [
    {
      meterKind: METER_KIND.compute,
      allowance: allowance.computeVcpuHours,
      ...shared,
    },
    {
      meterKind: METER_KIND.memory,
      allowance: allowance.memoryGbHours * BYTES_PER_GB,
      ...shared,
    },
  ];
}
