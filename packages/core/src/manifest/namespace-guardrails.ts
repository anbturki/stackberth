// Namespace-level guardrails: ResourceQuota, LimitRange, and NetworkPolicy
// for org-scoped namespaces in the tenant's host cluster.

import {
  CNPG_SYSTEM_NAMESPACE,
  K3S_POD_CIDR,
  TENANT_EGRESS_BLOCKED_CIDRS,
} from "@aliturki/stackberth-common/constants";
import {
  cpuToMillicores,
  memoryToMi,
  type ResolvedNamespacePlan,
  type ResourceOverrides,
} from "@aliturki/stackberth-common/schemas";
import type {
  KubernetesObject,
  V1LimitRange,
  V1Namespace,
  V1NetworkPolicy,
  V1ResourceQuota,
} from "@kubernetes/client-node";

export const NAMESPACE_ORG_LABEL = "stackberth.dev/org-id";

const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by";
const MANAGED_BY_VALUE = "stackberth-console";

function ownershipLabels(orgId: string): Record<string, string> {
  return { [MANAGED_BY_LABEL]: MANAGED_BY_VALUE, [NAMESPACE_ORG_LABEL]: orgId };
}

export function synthesizeNamespace(name: string, orgId: string): V1Namespace {
  return {
    apiVersion: "v1",
    kind: "Namespace",
    metadata: { name, labels: ownershipLabels(orgId) },
  };
}

export function namespaceDefaultDenyNpName(namespace: string): string {
  return `${namespace}-default-deny`;
}

export function namespaceAllowBaselineNpName(namespace: string): string {
  return `${namespace}-allow-baseline`;
}

export function namespaceManagedControlCnpName(namespace: string): string {
  return `${namespace}-managed-control`;
}

// Every CNPG-managed pod (instance pods AND bootstrap Job pods like initdb,
// which carry cnpg.io/jobRole but no podRole) has a cnpg.io/cluster label;
// tenant app pods never do. Selecting podRole=instance alone strands initdb
// (apiserver i/o timeout during bootstrap).
const CNPG_POD_SELECTOR = {
  matchExpressions: [{ key: "cnpg.io/cluster", operator: "Exists" }],
} as const;

// Cilium-native control-plane allowances the plain baseline can't express under
// deny-by-default, scoped to CNPG-managed pods only (never tenant workloads):
//   - egress to the kube-apiserver via the `kube-apiserver` entity (a plain
//     NetworkPolicy can only target the ClusterIP, which Cilium ignores because
//     it enforces egress on the post-DNAT node endpoint; the entity resolves the
//     real apiserver IPs itself, so no hardcoded IP).
//   - ingress from the CloudNativePG operator's namespace, matched by namespace
//     identity, not an ipBlock (Cilium matches intra-cluster traffic by
//     identity). Ports 8000 + 5432 per cloudnative-pg.io/docs/devel/networking:
//     "the operator can reach every cluster pod on ports 8000 and 5432".
// Both are what a CNPG-managed Postgres needs to reconcile in a locked-down
// tenant namespace. Additive with the plain default-deny + allow-baseline.
export function synthesizeNamespaceManagedControlCnp(
  namespace: string,
): KubernetesObject {
  return {
    apiVersion: "cilium.io/v2",
    kind: "CiliumNetworkPolicy",
    metadata: {
      name: namespaceManagedControlCnpName(namespace),
      namespace,
      labels: { [MANAGED_BY_LABEL]: MANAGED_BY_VALUE },
    },
    spec: {
      endpointSelector: CNPG_POD_SELECTOR,
      egress: [{ toEntities: ["kube-apiserver"] }],
      ingress: [
        {
          fromEndpoints: [
            {
              matchLabels: {
                "k8s:io.kubernetes.pod.namespace": CNPG_SYSTEM_NAMESPACE,
              },
            },
          ],
          toPorts: [
            {
              ports: [
                { port: "5432", protocol: "TCP" },
                { port: "8000", protocol: "TCP" },
              ],
            },
          ],
        },
      ],
    },
  } as KubernetesObject;
}

export function synthesizeNamespaceDefaultDenyNp(
  namespace: string,
): V1NetworkPolicy {
  return {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    metadata: {
      name: namespaceDefaultDenyNpName(namespace),
      namespace,
      labels: { [MANAGED_BY_LABEL]: MANAGED_BY_VALUE },
    },
    spec: { podSelector: {}, policyTypes: ["Ingress", "Egress"] },
  };
}

// Ports a client may reach a `workspace`-scoped managed service on across
// same-org namespaces (Postgres, Valkey). Egress-only opening; the target's
// reach NetworkPolicy is the real gate.
const CROSS_NAMESPACE_DB_PORTS = [
  { protocol: "TCP", port: 5432 },
  { protocol: "TCP", port: 6379 },
] as const;

export function synthesizeNamespaceAllowBaselineNp(
  namespace: string,
  orgId: string,
): V1NetworkPolicy {
  return {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    metadata: {
      name: namespaceAllowBaselineNpName(namespace),
      namespace,
      labels: { [MANAGED_BY_LABEL]: MANAGED_BY_VALUE },
    },
    spec: {
      podSelector: {},
      policyTypes: ["Ingress", "Egress"],
      ingress: [
        { _from: [{ podSelector: {} }] },
        // Cilium ingress proxy + kubelet probes live in kube-system.
        {
          _from: [
            {
              namespaceSelector: {
                matchLabels: { "kubernetes.io/metadata.name": "kube-system" },
              },
            },
          ],
        },
        { _from: [{ ipBlock: { cidr: K3S_POD_CIDR } }] },
      ],
      egress: [
        { to: [{ podSelector: {} }] },
        {
          to: [
            {
              namespaceSelector: {
                matchLabels: { "kubernetes.io/metadata.name": "kube-system" },
              },
            },
          ],
          ports: [
            { protocol: "UDP", port: 53 },
            { protocol: "TCP", port: 53 },
          ],
        },
        // Cross-project reach within one workspace: allow egress to any
        // same-org namespace on the DB ports, so a client app can reach a
        // `workspace`-scoped database in a sibling project. Opening egress
        // within one org is safe; the target's ingress reach NP gates access.
        {
          to: [
            {
              namespaceSelector: {
                matchLabels: { [NAMESPACE_ORG_LABEL]: orgId },
              },
            },
          ],
          ports: [...CROSS_NAMESPACE_DB_PORTS],
        },
        {
          to: [
            {
              ipBlock: {
                cidr: "0.0.0.0/0",
                except: [...TENANT_EGRESS_BLOCKED_CIDRS],
              },
            },
          ],
          ports: [
            { protocol: "TCP", port: 443 },
            { protocol: "TCP", port: 80 },
            { protocol: "TCP", port: 5432 },
            { protocol: "TCP", port: 6379 },
          ],
        },
      ],
    },
  };
}

// Fixed per-container admission floors (not tier-sized): a pod that declares
// nothing lands memory-Guaranteed at these defaults, and
// `maxLimitRequestRatio.memory: 1` makes request==limit an invariant. No
// default CPU limit: workloads burst into idle headroom. The per-container max
// and the namespace quota are tier-derived (the ResolvedNamespacePlan).
const NS_LIMIT_FLOORS = {
  defaultRequestCpu: "50m",
  memoryDefault: "256Mi",
  minCpu: "10m",
  minMemory: "32Mi",
} as const;

// A per-container ceiling (the tier's cpuLimit/memoryLimit, or an admin
// override of it) must sit at or above every LimitRange floor it caps: the
// apiserver rejects a LimitRange whose max < min OR max < defaultRequest OR
// max < default, and a rejected LimitRange means the namespace admits no pods
// at all. Both resources carry a defaultRequest, so the binding floor is the
// largest of (min, defaultRequest, default) for each. Memory: max(minMemory
// 32Mi, memoryDefault 256Mi). CPU: max(minCpu 10m, defaultRequestCpu 50m) - the
// 50m default request binds `max.cpu` even though there is no default CPU
// limit. Kept next to NS_LIMIT_FLOORS so the check follows the floors if they
// are retuned.
const MIN_CONTAINER_MEMORY_MI = Math.max(
  memoryToMi(NS_LIMIT_FLOORS.memoryDefault),
  memoryToMi(NS_LIMIT_FLOORS.minMemory),
);
const MIN_CONTAINER_CPU_MILLICORES = Math.max(
  cpuToMillicores(NS_LIMIT_FLOORS.minCpu),
  cpuToMillicores(NS_LIMIT_FLOORS.defaultRequestCpu),
);

// Returns a human-readable reason a workload override would push the per-
// container ceiling below the namespace floor (so the setter can reject it
// before it wedges every deploy), or null when the overrides are safe. Only
// the workload knobs feed the tenant LimitRange; controlPlane overrides size
// the (dormant) vcluster and are out of scope here.
export function overrideFloorViolation(
  overrides: ResourceOverrides | null | undefined,
): string | null {
  const w = overrides?.workload;
  if (!w) return null;
  if (w.memoryLimit && memoryToMi(w.memoryLimit) < MIN_CONTAINER_MEMORY_MI) {
    return `memory limit ${w.memoryLimit} is below the ${NS_LIMIT_FLOORS.memoryDefault} namespace floor`;
  }
  if (
    w.cpuLimit &&
    cpuToMillicores(w.cpuLimit) < MIN_CONTAINER_CPU_MILLICORES
  ) {
    return `cpu limit ${w.cpuLimit} is below the ${NS_LIMIT_FLOORS.defaultRequestCpu} namespace floor`;
  }
  return null;
}

// Per-namespace ceiling (tier-derived) so one org cannot exhaust the shared
// host. Overcommit CPU, never memory: CPU is compressible (a limit only
// throttles), memory is not (over-limit OOM-kills). So the quota caps CPU/memory
// *requests* but sets no `limits.cpu` - a CPU-limits quota would force every pod
// to declare a throttling CPU limit; memory is Guaranteed (request==limit).
export function synthesizeNamespaceResourceQuota(
  namespace: string,
  plan: ResolvedNamespacePlan,
): V1ResourceQuota {
  return {
    apiVersion: "v1",
    kind: "ResourceQuota",
    metadata: { name: `${namespace}-quota`, namespace },
    spec: {
      hard: {
        "requests.cpu": plan.quota.requestsCpu,
        "requests.memory": plan.quota.requestsMemory,
        "limits.memory": plan.quota.limitsMemory,
        pods: String(plan.quota.pods),
        // Cap PVC count + aggregate storage so a tenant can't exhaust the
        // shared host's disk (canonical ResourceQuota keys per k8s docs).
        persistentvolumeclaims: String(plan.quota.pvcs),
        "requests.storage": plan.quota.requestsStorage,
      },
    },
  };
}

// Defaults + bounds for pods that declare no resources, and the memory
// request==limit invariant. The per-container max is the tier-derived ceiling.
export function synthesizeNamespaceLimitRange(
  namespace: string,
  plan: ResolvedNamespacePlan,
): V1LimitRange {
  return {
    apiVersion: "v1",
    kind: "LimitRange",
    metadata: { name: `${namespace}-defaults`, namespace },
    spec: {
      limits: [
        {
          type: "Container",
          defaultRequest: {
            cpu: NS_LIMIT_FLOORS.defaultRequestCpu,
            memory: NS_LIMIT_FLOORS.memoryDefault,
          },
          // SDK maps reserved `default` to `_default` on the wire. No cpu key:
          // pods get no default CPU limit and stay burstable.
          _default: { memory: NS_LIMIT_FLOORS.memoryDefault },
          maxLimitRequestRatio: { memory: "1" },
          min: {
            cpu: NS_LIMIT_FLOORS.minCpu,
            memory: NS_LIMIT_FLOORS.minMemory,
          },
          max: {
            cpu: plan.container.maxCpu,
            memory: plan.container.maxMemory,
          },
        },
      ],
    },
  };
}
