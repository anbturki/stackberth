import {
  K3S_POD_CIDR,
  TENANT_EGRESS_BLOCKED_CIDRS,
} from "@aliturki/stackberth-common/constants";
import type { V1NetworkPolicy } from "@kubernetes/client-node";

// Host-side per-project per-env baseline NetworkPolicies.
// Declared host-side to sidestep the vCluster v0.34 syncer rewriting
// namespaceSelectors into podSelectors.
//
// The podSelector matches pods carrying both vCluster labels for this
// (vclusterName, envNamespace) pair; vCluster sync writes these onto
// every synced workload pod.

export const PROJECT_NP_OWNER_LABEL = "stackberth.dev/project-id";
export const PROJECT_NP_ENV_NS_LABEL = "stackberth.dev/env-namespace";

export type ProjectBaselineNpInput = {
  projectId: string;
  envNamespace: string;
  hostNamespace: string;
  vclusterName: string;
};

function ownershipLabels(
  input: ProjectBaselineNpInput,
): Record<string, string> {
  return {
    "app.kubernetes.io/managed-by": "stackberth-console",
    [PROJECT_NP_OWNER_LABEL]: input.projectId,
    [PROJECT_NP_ENV_NS_LABEL]: input.envNamespace,
  };
}

function tenantPodSelector(input: ProjectBaselineNpInput) {
  return {
    matchLabels: {
      "vcluster.loft.sh/managed-by": input.vclusterName,
      "vcluster.loft.sh/namespace": input.envNamespace,
    },
  };
}

export function projectDefaultDenyNpName(envNamespace: string): string {
  return `${envNamespace}-default-deny`;
}

export function projectAllowBaselineNpName(envNamespace: string): string {
  return `${envNamespace}-allow-baseline`;
}

export function synthesizeProjectDefaultDenyNp(
  input: ProjectBaselineNpInput,
): V1NetworkPolicy {
  return {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    metadata: {
      name: projectDefaultDenyNpName(input.envNamespace),
      namespace: input.hostNamespace,
      labels: ownershipLabels(input),
    },
    spec: {
      podSelector: tenantPodSelector(input),
      policyTypes: ["Ingress", "Egress"],
    },
  };
}

export function synthesizeProjectAllowBaselineNp(
  input: ProjectBaselineNpInput,
): V1NetworkPolicy {
  const selfSelector = tenantPodSelector(input);
  return {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    metadata: {
      name: projectAllowBaselineNpName(input.envNamespace),
      namespace: input.hostNamespace,
      labels: ownershipLabels(input),
    },
    spec: {
      podSelector: selfSelector,
      policyTypes: ["Ingress", "Egress"],
      ingress: [
        { _from: [{ podSelector: selfSelector }] },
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
        {
          to: [
            {
              podSelector: {
                matchLabels: {
                  "vcluster.loft.sh/managed-by": input.vclusterName,
                  "vcluster.loft.sh/namespace": "kube-system",
                },
              },
            },
          ],
          ports: [
            { protocol: "UDP", port: 1053 },
            { protocol: "TCP", port: 1053 },
          ],
        },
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
        {
          to: [
            {
              namespaceSelector: {
                matchLabels: {
                  "kubernetes.io/metadata.name": input.hostNamespace,
                },
              },
            },
          ],
          ports: [
            { protocol: "TCP", port: 5432 },
            { protocol: "TCP", port: 6379 },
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
          ports: [
            { protocol: "TCP", port: 443 },
            { protocol: "TCP", port: 80 },
            { protocol: "TCP", port: 5432 },
          ],
        },
      ],
    },
  };
}
