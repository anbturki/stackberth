// Lazy-loaded singleton client to the host K3s. Builds once per process;
// host kubeconfig changes require a pod restart. Shared by every service
// that talks to the host (cluster + deploy services).

import { k8s } from "@aliturki/stackberth-core/clients";

let cached: ReturnType<typeof k8s.createK8sClient> | null = null;

export function getHostClient() {
  if (!cached) {
    cached = k8s.createK8sClient(k8s.loadHostKubeconfig());
  }
  return cached;
}
