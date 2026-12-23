// Smoke for capacity guardrails: the overcommit-CPU-never-memory invariant across
// the tenant namespace guardrails and the synthesized tenant Deployment. Pins:
// no forced CPU limit anywhere (CPU is compressible; a limit only throttles),
// and memory request == limit (memory is incompressible; a packed node's
// worst-case memory = sum(requests) <= allocatable, so it cannot OOM-cascade).
// Pure (no network/DB), so it always runs (no gate).

import {
  CLUSTER_TIER,
  type ClusterTier,
  resolveNamespacePlan,
  resolveNamespacePlanSafe,
  resourceOverridesSchema,
  TIER_SPECS,
  templateSpecSchema,
} from "@aliturki/stackberth-common/schemas";
import {
  overrideFloorViolation,
  synthesizeDeployment,
  synthesizeNamespaceLimitRange,
  synthesizeNamespaceResourceQuota,
  template,
  valkey,
} from "@aliturki/stackberth-core/manifest";
import { ceilingFromPlan } from "../src/services/capacity/right-size";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

const NS = "acme-prod";
const plan = resolveNamespacePlan(CLUSTER_TIER.HOBBY);

async function main() {
  console.log(
    "[1] tenant ResourceQuota caps requests but forces no CPU limit ...",
  );
  const quota = synthesizeNamespaceResourceQuota(NS, plan);
  const hard = (quota.spec as { hard?: Record<string, string> }).hard ?? {};
  assert(
    !("limits.cpu" in hard),
    "quota must not set limits.cpu (would force a throttling CPU limit)",
  );
  assert(hard["requests.cpu"] !== undefined, "quota should cap requests.cpu");
  assert(
    hard["requests.memory"] !== undefined,
    "quota should cap requests.memory",
  );
  assert(hard["limits.memory"] !== undefined, "quota should cap limits.memory");

  console.log(
    "[2] tenant LimitRange: no default CPU limit, memory request==limit ...",
  );
  const lr = synthesizeNamespaceLimitRange(NS, plan);
  // SDK maps the reserved `default` field to `_default` at runtime.
  const item = (
    lr.spec as {
      limits?: Array<{
        _default?: Record<string, string>;
        defaultRequest?: Record<string, string>;
        maxLimitRequestRatio?: Record<string, string>;
      }>;
    }
  ).limits?.[0];
  assert(item !== undefined, "LimitRange must declare a Container limit item");
  assert(
    item._default?.cpu === undefined,
    "LimitRange must not default a CPU limit",
  );
  assert(
    item.maxLimitRequestRatio?.memory === "1",
    "LimitRange must force memory request==limit via maxLimitRequestRatio.memory=1",
  );
  assert(
    item.defaultRequest?.memory === item._default?.memory,
    "default memory request must equal default memory limit (satisfies ratio 1)",
  );

  console.log(
    "[3] synthesized tenant Deployment: memory request==limit, no CPU limit ...",
  );
  const dep = synthesizeDeployment({
    serviceId: "svc_smoke",
    serviceSlug: "smoke",
    organizationId: "org_smoke",
    organizationSlug: "acme",
    namespace: NS,
    imageRef: "registry.example.com/acme/smoke:abc123",
    port: 3000,
  });
  const container = dep.spec?.template?.spec?.containers?.[0];
  const res = container?.resources;
  assert(res !== undefined, "container must declare resources");
  assert(
    res.requests?.memory === res.limits?.memory,
    `memory request must equal limit, got req=${res.requests?.memory} limit=${res.limits?.memory}`,
  );
  assert(
    res.limits?.cpu === undefined,
    "container must have no default CPU limit",
  );
  assert(
    res.requests?.cpu !== undefined,
    "container should still declare a CPU request",
  );

  console.log(
    "[4] Valkey StatefulSet: memory request==limit (LimitRange admission) ...",
  );
  const sts = valkey.synthesizeValkeyStatefulSet({
    managedServiceId: "ms_smoke",
    organizationId: "org_smoke",
    organizationSlug: "acme",
    projectSlug: "web",
    namespace: NS,
    name: "web-cache",
    image: "valkey/valkey:8-alpine",
    storageSize: "1Gi",
    resources: { requestsCpu: "50m", limitsMemory: "256Mi" },
    password: "smoke-password",
  });
  const vres = sts.spec?.template?.spec?.containers?.[0]?.resources;
  assert(vres !== undefined, "valkey container must declare resources");
  assert(
    vres.requests?.memory === vres.limits?.memory,
    `valkey memory request must equal limit, got req=${vres.requests?.memory} limit=${vres.limits?.memory}`,
  );
  assert(
    vres.limits?.cpu === undefined,
    "valkey must have no default CPU limit",
  );

  console.log(
    "[5] template workload: memory request==limit (LimitRange admission) ...",
  );
  const tplSpec = templateSpecSchema.parse({ image: "nats:2.10-alpine" });
  const tplObjects = template.synthesizeTemplateInstance({
    instance: { id: "ti_smoke", slug: "nats", namespace: NS },
    organization: { id: "org_smoke", slug: "acme" },
    project: { slug: "web" },
    spec: tplSpec,
    resolvedSecrets: {},
    injectedEnv: [],
  });
  const workload = tplObjects.find(
    (o) => o.kind === "Deployment" || o.kind === "StatefulSet",
  ) as
    | {
        spec?: {
          template?: {
            spec?: {
              containers?: Array<{
                resources?: {
                  requests?: Record<string, string>;
                  limits?: Record<string, string>;
                };
              }>;
            };
          };
        };
      }
    | undefined;
  const tres = workload?.spec?.template?.spec?.containers?.[0]?.resources;
  assert(tres !== undefined, "template container must declare resources");
  assert(
    tres.requests?.memory === tres.limits?.memory,
    `template memory request must equal limit, got req=${tres.requests?.memory} limit=${tres.limits?.memory}`,
  );

  console.log(
    "[6] tier-driven quota/LimitRange: synth matches the resolved plan, tiers differ ...",
  );
  const tiers: ClusterTier[] = [CLUSTER_TIER.HOBBY, CLUSTER_TIER.PRO];
  for (const tier of tiers) {
    const spec = TIER_SPECS[tier];
    assert(spec !== null, `tier ${tier} should be sized`);
    const p = resolveNamespacePlan(tier);
    // The plan derives from TIER_SPECS.workload (no hardcoded numbers here).
    assert(
      p.quota.requestsCpu === spec.workload.cpuRequest &&
        p.quota.requestsMemory === spec.workload.memoryLimit &&
        p.quota.limitsMemory === spec.workload.memoryLimit &&
        p.quota.pods === spec.workload.pods &&
        p.quota.pvcs === spec.workload.pvcs &&
        p.quota.requestsStorage === spec.workload.storage &&
        p.container.maxCpu === spec.workload.cpuLimit &&
        p.container.maxMemory === spec.workload.memoryLimit,
      `resolved plan for ${tier} must derive from TIER_SPECS.workload`,
    );
    // The synthesizers faithfully render the plan.
    const hard =
      (
        synthesizeNamespaceResourceQuota(NS, p).spec as {
          hard?: Record<string, string>;
        }
      ).hard ?? {};
    assert(
      hard["requests.cpu"] === p.quota.requestsCpu &&
        hard["requests.memory"] === p.quota.requestsMemory &&
        hard["limits.memory"] === p.quota.limitsMemory &&
        hard.pods === String(p.quota.pods) &&
        hard.persistentvolumeclaims === String(p.quota.pvcs) &&
        hard["requests.storage"] === p.quota.requestsStorage,
      `quota for ${tier} must match the plan, got ${JSON.stringify(hard)}`,
    );
    const max =
      (
        synthesizeNamespaceLimitRange(NS, p).spec as {
          limits?: Array<{ max?: Record<string, string> }>;
        }
      ).limits?.[0]?.max ?? {};
    assert(
      max.cpu === p.container.maxCpu && max.memory === p.container.maxMemory,
      `LimitRange max for ${tier} must match the plan, got ${JSON.stringify(max)}`,
    );
  }
  const hobbyPlan = resolveNamespacePlan(CLUSTER_TIER.HOBBY);
  const proPlan = resolveNamespacePlan(CLUSTER_TIER.PRO);
  assert(
    hobbyPlan.quota.requestsCpu !== proPlan.quota.requestsCpu &&
      hobbyPlan.quota.pods !== proPlan.quota.pods &&
      hobbyPlan.quota.pvcs !== proPlan.quota.pvcs &&
      hobbyPlan.quota.requestsStorage !== proPlan.quota.requestsStorage,
    "tiers must produce different envelopes",
  );

  console.log(
    "[7] resourceOverrides deep-merge wins over the tier default ...",
  );
  const proSpec = TIER_SPECS[CLUSTER_TIER.PRO];
  assert(proSpec !== null, "pro should be sized");
  const bumpedPods = proSpec.workload.pods + 150;
  const overridden = resolveNamespacePlan(CLUSTER_TIER.PRO, {
    workload: { pods: bumpedPods, pvcs: 99, storage: "1Gi" },
  });
  assert(
    overridden.quota.pods === bumpedPods &&
      overridden.quota.pvcs === 99 &&
      overridden.quota.requestsStorage === "1Gi",
    `resourceOverrides.workload {pods,pvcs,storage} must win, got ${JSON.stringify(overridden.quota)}`,
  );

  console.log(
    "[8] right-sizer ceiling is the tier envelope, below the schema cap ...",
  );
  const hobbyCeil = ceilingFromPlan(hobbyPlan);
  const proCeil = ceilingFromPlan(proPlan);
  assert(
    hobbyCeil.cpuMillicores === Number(hobbyPlan.container.maxCpu) * 1000 &&
      proCeil.cpuMillicores === Number(proPlan.container.maxCpu) * 1000,
    "right-sizer cpu ceiling must equal the tier's cpuLimit in millicores",
  );
  assert(
    hobbyCeil.cpuMillicores < proCeil.cpuMillicores &&
      proCeil.cpuMillicores < 64_000 &&
      proCeil.memoryMi < 128 * 1024,
    "tier ceilings must be tier-ordered and below the absolute schema cap",
  );

  console.log(
    "[9] resourceOverrides schema accepts k8s quantities, rejects the rest ...",
  );
  assert(
    resourceOverridesSchema.safeParse({
      workload: { cpuLimit: "500m", memoryLimit: "2Gi", storage: "20Gi" },
    }).success,
    "valid k8s quantities must parse",
  );
  for (const bad of ["2G", "fast", "1024", "512"]) {
    assert(
      !resourceOverridesSchema.safeParse({ workload: { memoryLimit: bad } })
        .success,
      `memory override "${bad}" must be rejected (not a Mi/Gi quantity)`,
    );
  }
  assert(
    !resourceOverridesSchema.safeParse({ workload: { cpuLimit: "fast" } })
      .success,
    'cpu override "fast" must be rejected',
  );

  console.log(
    "[10] floor coupling: an override below the namespace floor is flagged ...",
  );
  assert(
    overrideFloorViolation(null) === null &&
      overrideFloorViolation(undefined) === null,
    "no overrides => no violation",
  );
  assert(
    overrideFloorViolation({ workload: { memoryLimit: "2Gi" } }) === null,
    "a memory override at/above the floor must pass",
  );
  assert(
    overrideFloorViolation({ workload: { memoryLimit: "128Mi" } }) !== null,
    "a memory override below the 256Mi floor must be flagged (LimitRange max<default)",
  );
  assert(
    overrideFloorViolation({ workload: { cpuLimit: "5m" } }) !== null,
    "a cpu override below the 10m min must be flagged (LimitRange max<min)",
  );
  // The 50m defaultRequest.cpu also binds max.cpu, so [10m,50m) must be flagged
  // even though it clears the 10m min - else the LimitRange has default>max.
  assert(
    overrideFloorViolation({ workload: { cpuLimit: "30m" } }) !== null,
    "a cpu override in [10m,50m) must be flagged (LimitRange defaultRequest>max)",
  );
  assert(
    overrideFloorViolation({ workload: { cpuLimit: "50m" } }) === null,
    "a cpu override at the 50m default-request floor must pass",
  );

  console.log(
    "[11] resolveNamespacePlanSafe: unsized tier yields null, never throws ...",
  );
  assert(
    resolveNamespacePlanSafe(CLUSTER_TIER.DEDICATED) === null,
    "dedicated (no spec) must resolve to null, not throw",
  );
  assert(
    resolveNamespacePlanSafe(CLUSTER_TIER.HOBBY) !== null,
    "hobby must resolve to a plan",
  );

  console.log("");
  console.log("OK - capacity-guardrails smoke (11/11 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
