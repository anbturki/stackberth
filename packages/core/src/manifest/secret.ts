// Synthesize the tenant env Secret for a managed-build service. The
// Secret holds the decrypted runtime env vars; the Deployment mounts
// every key via envFrom (see deployment.ts). Returns null when the
// service has no env vars so callers can skip-apply (mounting a
// non-existent Secret would CrashLoop the pod).
//
// The plaintext lands in vCluster etcd. Acceptable because:
//   - vCluster is per-tenant; only that tenant's pods can read it
//   - the Secret never re-enters our control plane (no list/get loop)
//   - the deploy intent applies directly to vCluster, not via Argo, so
//     plaintext isn't persisted in any Application CR

import type { V1Secret } from "@kubernetes/client-node";
import { serviceLabels } from "./labels";
import { envSecretName, type ServiceManifestInput } from "./types";

export function synthesizeEnvSecret(
  input: ServiceManifestInput,
): V1Secret | null {
  const envSecret = input.envSecret;
  if (!envSecret || Object.keys(envSecret).length === 0) return null;
  return {
    apiVersion: "v1",
    kind: "Secret",
    type: "Opaque",
    metadata: {
      name: envSecretName(input.serviceSlug),
      namespace: input.namespace,
      labels: {
        ...serviceLabels(input),
        "stackberth.dev/component": "tenant-env",
      },
    },
    stringData: envSecret,
  };
}
