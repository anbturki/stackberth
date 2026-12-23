// Reach NetworkPolicy for a `workspace`-scoped workload (app or managed
// service). Selects the workload's pods and allows ingress from any namespace
// carrying the same org-id label, so a client in one project can reach a
// database (or app) in a sibling project of the same workspace. Egress within
// one org is opened by the namespace allow-baseline; ingress on the target,
// synthesized here, is the real gate.

import type { V1NetworkPolicy } from "@kubernetes/client-node";
import { NAMESPACE_ORG_LABEL } from "./namespace-guardrails";

// Deterministic per-workload reach-NP name. Kept distinct from the workload's
// Ingress/Service (which reuse the slug) so a delete of one never touches the
// other.
export function workspaceReachNpName(workloadName: string): string {
  return `${workloadName}-workspace-reach`;
}

export type WorkspaceReachNpInput = {
  namespace: string;
  // Deterministic per-workload name for the policy (stable across reconciles).
  name: string;
  // Stable pod-selector for the workload whose ingress this policy opens.
  podSelector: Record<string, string>;
  orgId: string;
};

export function synthesizeWorkspaceReachNp(
  input: WorkspaceReachNpInput,
): V1NetworkPolicy {
  return {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    metadata: {
      name: input.name,
      namespace: input.namespace,
      // Carry the workload identity labels (incl. the service-ownership label)
      // so the apply pipeline's delete-if-owned prune can attribute this policy
      // to the workload before removing it on a scope downgrade.
      labels: {
        "app.kubernetes.io/managed-by": "stackberth-console",
        ...input.podSelector,
      },
    },
    spec: {
      podSelector: { matchLabels: input.podSelector },
      policyTypes: ["Ingress"],
      ingress: [
        {
          _from: [
            {
              namespaceSelector: {
                matchLabels: { [NAMESPACE_ORG_LABEL]: input.orgId },
              },
            },
          ],
        },
      ],
    },
  };
}
