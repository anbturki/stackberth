import type { V1PersistentVolumeClaim } from "@kubernetes/client-node";
import type { K8sClient } from "./client";

// Read-only list of the PVCs in a namespace. Used by the rollout headroom audit
// to count PVCs + sum requested storage directly, since an older
// ResourceQuota may not track persistentvolumeclaims/requests.storage in its
// status.used.
export async function listNamespacedPersistentVolumeClaims(
  client: K8sClient,
  namespace: string,
): Promise<V1PersistentVolumeClaim[]> {
  const res = await client.core.listNamespacedPersistentVolumeClaim({
    namespace,
  });
  return res.items;
}
