// Build-path cluster primitives (namespace, quota/limits, PriorityClass,
// node-sysctl DaemonSet) SSA-applied idempotently before the first build.

import { TENANT_EGRESS_BLOCKED_CIDRS } from "@aliturki/stackberth-common/constants";
import type {
  KubernetesObject,
  V1DaemonSet,
  V1LimitRange,
  V1Namespace,
  V1NetworkPolicy,
  V1PriorityClass,
  V1ResourceQuota,
} from "@kubernetes/client-node";
import { apply } from "./apply";
import type { K8sClient } from "./client";

const FIELD_MANAGER = "stackberth-console-build";

// Shared with jobs.ts: the build pod's CPU request. Low request because
// workers are at ~90% requested but only ~25% actual utilization; BuildKit
// bursts into idle headroom.
export const BUILD_CPU_REQUEST = "100m";

const BUILD_CPU_REQUEST_QUOTA = "1";
const BUILD_MIN_CPU = "25m";
const BUILD_MAX_CPU = "2";
const BUILD_MIN_MEMORY = "256Mi";
const BUILD_MAX_PODS = "12";

// Ubuntu 24.04 kernel.apparmor_restrict_unprivileged_userns=1 blocks
// rootlesskit's user-namespace creation even with Pod AppArmor: Unconfined.
const NODE_SYSCTL_IMAGE = "busybox:1.37";
const NODE_SYSCTL_NAME = "node-sysctl-buildkit-rootless";
const KUBE_SYSTEM = "kube-system";

export type BuildPrimitivesInput = {
  namespace: string;
  // Empty string skips PriorityClass synthesis (jobs.ts omits the field to match).
  priorityClassName: string;
  memoryRequest: string;
  memoryLimit: string;
  maxConcurrentBuilds: number;
  registryNamespace: string;
};

export function buildPrimitiveManifests(
  input: BuildPrimitivesInput,
): KubernetesObject[] {
  const { namespace, priorityClassName } = input;
  const objects: KubernetesObject[] = [
    namespaceManifest(namespace),
    resourceQuotaManifest(input),
    limitRangeManifest(input),
    networkPolicyManifest(input),
    nodeSysctlDaemonSet(),
  ];
  if (priorityClassName.length > 0) {
    objects.push(priorityClassManifest(priorityClassName));
  }
  return objects;
}

// Multiply a k8s memory quantity (Gi/Mi) by a factor, in Mi. Used to size the
// namespace quota from the per-pod limit so they stay consistent.
function scaleMemoryMi(qty: string, factor: number): string {
  const m = qty.match(/^(\d+(?:\.\d+)?)(Gi|Mi)$/);
  if (!m) throw new Error(`unsupported memory quantity: ${qty}`);
  const mi = Number(m[1]) * (m[2] === "Gi" ? 1024 : 1);
  return `${Math.ceil(mi * factor)}Mi`;
}

// SSA-apply every primitive. Idempotent: re-applying is a no-op once the
// objects exist and match. Throws on the first failure so the caller (the
// build orchestrator) fails the build with a concrete reason.
export async function ensureBuildPrimitives(
  client: K8sClient,
  input: BuildPrimitivesInput,
): Promise<void> {
  for (const obj of buildPrimitiveManifests(input)) {
    await apply(client, obj, { fieldManager: FIELD_MANAGER });
  }
}

function namespaceManifest(namespace: string): V1Namespace {
  return {
    apiVersion: "v1",
    kind: "Namespace",
    metadata: {
      name: namespace,
      labels: {
        "app.kubernetes.io/part-of": "stackberth-console",
        "app.kubernetes.io/component": "build-orchestrator",
      },
    },
  };
}

// Caps aggregate build reservation so builds can never crowd out tenant
// workloads. Sized at exactly concurrency x the per-pod shape (a pod's
// effective memory is max(initContainer, buildkit) = the limit), so the quota
// admits every build the orchestrator spawns and nothing more.
function resourceQuotaManifest(input: BuildPrimitivesInput): V1ResourceQuota {
  const { namespace, memoryRequest, memoryLimit, maxConcurrentBuilds } = input;
  return {
    apiVersion: "v1",
    kind: "ResourceQuota",
    metadata: { name: `${namespace}-quota`, namespace },
    spec: {
      hard: {
        "requests.cpu": BUILD_CPU_REQUEST_QUOTA,
        "requests.memory": scaleMemoryMi(memoryRequest, maxConcurrentBuilds),
        "limits.memory": scaleMemoryMi(memoryLimit, maxConcurrentBuilds),
        pods: BUILD_MAX_PODS,
      },
    },
  };
}

// Defaults + bounds for the build namespace. No default.cpu (builds burst into
// idle headroom, fair-share under contention). max.memory tracks the per-pod
// limit so an explicit build limit is never rejected by its own guardrail.
function limitRangeManifest(input: BuildPrimitivesInput): V1LimitRange {
  const { namespace, memoryRequest, memoryLimit } = input;
  return {
    apiVersion: "v1",
    kind: "LimitRange",
    metadata: { name: `${namespace}-defaults`, namespace },
    spec: {
      limits: [
        {
          type: "Container",
          defaultRequest: { cpu: BUILD_CPU_REQUEST, memory: memoryRequest },
          // SDK maps `default` to `_default`; serializes back on the wire.
          _default: { memory: memoryLimit },
          min: { cpu: BUILD_MIN_CPU, memory: BUILD_MIN_MEMORY },
          max: { cpu: BUILD_MAX_CPU, memory: memoryLimit },
        },
      ],
    },
  };
}

// Dockerfile RUN steps are tenant code. Builds may reach DNS, the in-cluster
// registry and the public internet, and nothing may reach a build.
function networkPolicyManifest(input: BuildPrimitivesInput): V1NetworkPolicy {
  const { namespace, registryNamespace } = input;
  return {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    metadata: { name: `${namespace}-fence`, namespace },
    spec: {
      podSelector: {},
      policyTypes: ["Ingress", "Egress"],
      ingress: [],
      egress: [
        {
          to: [
            {
              namespaceSelector: {
                matchLabels: { "kubernetes.io/metadata.name": KUBE_SYSTEM },
              },
            },
          ],
          ports: [
            { protocol: "UDP", port: 53 },
            { protocol: "TCP", port: 53 },
          ],
        },
        {
          to: [
            {
              namespaceSelector: {
                matchLabels: {
                  "kubernetes.io/metadata.name": registryNamespace,
                },
              },
            },
          ],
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
        },
      ],
    },
  };
}

// Build pods sit below default-priority (0) tenant + platform pods and never
// preempt: a build waits for room instead of evicting real workloads.
function priorityClassManifest(name: string): V1PriorityClass {
  return {
    apiVersion: "scheduling.k8s.io/v1",
    kind: "PriorityClass",
    metadata: { name },
    value: -10,
    preemptionPolicy: "Never",
    globalDefault: false,
    description:
      "stackberth-console BuildKit build Jobs: below default workloads, non-preempting.",
  };
}

function nodeSysctlDaemonSet(): V1DaemonSet {
  const labels = {
    "app.kubernetes.io/name": NODE_SYSCTL_NAME,
    "app.kubernetes.io/component": "node-init",
  };
  return {
    apiVersion: "apps/v1",
    kind: "DaemonSet",
    metadata: { name: NODE_SYSCTL_NAME, namespace: KUBE_SYSTEM, labels },
    spec: {
      selector: { matchLabels: { "app.kubernetes.io/name": NODE_SYSCTL_NAME } },
      template: {
        metadata: { labels: { "app.kubernetes.io/name": NODE_SYSCTL_NAME } },
        spec: {
          // Tolerate everything so init runs on control-plane + any tainted
          // (future build-pool) nodes too.
          tolerations: [{ operator: "Exists" }],
          hostPID: true,
          containers: [
            {
              name: "sysctl",
              image: NODE_SYSCTL_IMAGE,
              command: ["sh", "-euxc"],
              args: [
                [
                  "sysctl -w kernel.apparmor_restrict_unprivileged_userns=0",
                  "sysctl -w user.max_user_namespaces=63359",
                  "mkdir -p /host-etc/sysctl.d",
                  "cat > /host-etc/sysctl.d/99-buildkit-rootless.conf <<'EOF'",
                  "kernel.apparmor_restrict_unprivileged_userns=0",
                  "user.max_user_namespaces=63359",
                  "EOF",
                  'echo "sysctls applied; sleeping"',
                  "sleep infinity",
                ].join("\n"),
              ],
              securityContext: { privileged: true },
              volumeMounts: [{ name: "host-etc", mountPath: "/host-etc" }],
            },
          ],
          volumes: [
            { name: "host-etc", hostPath: { path: "/etc", type: "Directory" } },
          ],
        },
      },
    },
  };
}
