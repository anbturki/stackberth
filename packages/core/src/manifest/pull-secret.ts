// Synthesize the kubernetes.io/dockerconfigjson Secret that lets the
// kubelet pull tenant images from registry.example.com (zot in
// bearer-required mode). The Secret name is a platform constant so
// every synthesized Deployment can reference it without per-service
// negotiation. The pull-secret-reconciler keeps the contents fresh
// (token rotates well before its 24h expiry).

import type { V1Secret } from "@kubernetes/client-node";

// Platform-wide name for the per-vCluster pull Secret. Stable so the
// synth Deployment can hardcode the reference and the reconciler
// upserts under the same key.
export const REGISTRY_PULL_SECRET_NAME = "stackberth-registry-pull";

export type RegistryPullSecretInput = {
  namespace: string;
  // dockerconfigjson string (use dockerConfigJsonForRegistry from
  // @aliturki/stackberth-core/clients/registry to produce). Kept opaque here so the
  // synth package stays I/O-free.
  dockerConfigJson: string;
};

export function synthesizeRegistryPullSecret(
  input: RegistryPullSecretInput,
): V1Secret {
  return {
    apiVersion: "v1",
    kind: "Secret",
    type: "kubernetes.io/dockerconfigjson",
    metadata: {
      name: REGISTRY_PULL_SECRET_NAME,
      namespace: input.namespace,
      labels: {
        "app.kubernetes.io/managed-by": "stackberth-console",
        "stackberth.dev/component": "registry-pull",
      },
    },
    stringData: {
      ".dockerconfigjson": input.dockerConfigJson,
    },
  };
}
