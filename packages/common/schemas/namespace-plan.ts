import {
  type ClusterTier,
  type ResourceOverrides,
  TIER_SPECS,
} from "./cluster";
import { cpuToMillicores } from "./quantity";

// The tier-derived resource envelope for one tenant namespace: the numbers the
// ResourceQuota + LimitRange synthesizers need, resolved from a cluster's tier
// (+ admin overrides). Fixed admission floors (min/default request, the
// memory request==limit ratio) are NOT here - they are invariants the
// synthesizer owns, not tier-sized knobs.
export type ResolvedNamespacePlan = {
  // Namespace-aggregate ResourceQuota. No limits.cpu: CPU is overcommitted
  // (burstable), memory is not (request==limit => Guaranteed). Storage +
  // PVC count are capped too so one tenant can't hoard disk on the shared host.
  quota: {
    requestsCpu: string;
    requestsMemory: string;
    limitsMemory: string;
    pods: number;
    pvcs: number;
    requestsStorage: string;
  };
  // Per-container LimitRange ceiling.
  container: {
    maxCpu: string;
    maxMemory: string;
  };
};

// Pure: (tier + overrides) -> the namespace envelope. Mirrors the tier/override
// merge in create-cluster/plan.ts's resolveControlPlane. cpuRequest has no
// override by design (resourceOverridesSchema.workload omits it). Memory is
// Guaranteed, so the aggregate memory request and limit are the same number.
export function resolveNamespacePlan(
  tier: ClusterTier,
  overrides?: ResourceOverrides | null,
): ResolvedNamespacePlan {
  const spec = TIER_SPECS[tier];
  if (!spec) {
    throw new Error(`tier ${tier} is not yet sized; use hobby or pro for now`);
  }
  const w = spec.workload;
  const o = overrides?.workload;
  const memory = o?.memoryLimit ?? w.memoryLimit;
  return {
    quota: {
      requestsCpu: w.cpuRequest,
      requestsMemory: memory,
      limitsMemory: memory,
      pods: o?.pods ?? w.pods,
      pvcs: o?.pvcs ?? w.pvcs,
      requestsStorage: o?.storage ?? w.storage,
    },
    container: {
      maxCpu: o?.cpuLimit ?? w.cpuLimit,
      maxMemory: memory,
    },
  };
}

// Read-side variant for surfacing the envelope in API/MCP views: an unsized
// tier (dedicated) yields null instead of throwing, so listing a cluster never
// 500s on a tier the deploy path itself already refuses.
export function resolveNamespacePlanSafe(
  tier: ClusterTier,
  overrides?: ResourceOverrides | null,
): ResolvedNamespacePlan | null {
  return TIER_SPECS[tier] ? resolveNamespacePlan(tier, overrides) : null;
}

// Tenant-facing product view of a workspace's resource plan. The k8s ResourceQuota
// vocabulary (requestsCpu/limitsMemory/pods/pvcs) never crosses to end users or
// agents; this is the Railway/Vercel-shaped shape they read instead. CPU is
// normalized to whole/fractional vCPU (cores) so the k8s millicore "m" notation
// never leaks; memory + storage keep their human Gi/Mi units.
//   plan       - the pricing plan id (hobby/pro/...), or null when the workspace
//                is not provisioned yet (no active host resolved).
//   workspace  - the whole-workspace ceiling. null for an unsized plan.
//   perApp     - the per-app maximum (one service can't exceed this). null if unsized.
export type WorkspaceLimits = {
  plan: ClusterTier | null;
  workspace: {
    vcpu: number;
    memory: string;
    instances: number;
    volumes: number;
    storage: string;
  } | null;
  perApp: {
    maxVcpu: number;
    maxMemory: string;
  } | null;
};

function toVcpu(quantity: string): number {
  return cpuToMillicores(quantity) / 1000;
}

// (tier + overrides) -> the tenant-facing product view. An unsized tier
// (dedicated) resolves to a known plan id with null envelopes, so the caller can
// say "custom plan" without leaking that the sizing table has no row for it.
export function toWorkspaceLimits(
  tier: ClusterTier,
  overrides?: ResourceOverrides | null,
): WorkspaceLimits {
  const plan = resolveNamespacePlanSafe(tier, overrides);
  if (!plan) return { plan: tier, workspace: null, perApp: null };
  return {
    plan: tier,
    workspace: {
      vcpu: toVcpu(plan.quota.requestsCpu),
      memory: plan.quota.limitsMemory,
      instances: plan.quota.pods,
      volumes: plan.quota.pvcs,
      storage: plan.quota.requestsStorage,
    },
    perApp: {
      maxVcpu: toVcpu(plan.container.maxCpu),
      maxMemory: plan.container.maxMemory,
    },
  };
}
