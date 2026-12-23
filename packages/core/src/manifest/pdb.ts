import type { V1PodDisruptionBudget } from "@kubernetes/client-node";
import { selectorLabels, serviceLabels } from "./labels";
import type { ServiceManifestInput } from "./types";

export function synthesizePdb(
  input: ServiceManifestInput,
): V1PodDisruptionBudget | null {
  if (!input.pdb) return null;
  return {
    apiVersion: "policy/v1",
    kind: "PodDisruptionBudget",
    metadata: {
      name: input.serviceSlug,
      namespace: input.namespace,
      labels: serviceLabels(input),
    },
    spec: {
      minAvailable: input.pdb.minAvailable,
      selector: { matchLabels: selectorLabels(input) },
    },
  };
}
