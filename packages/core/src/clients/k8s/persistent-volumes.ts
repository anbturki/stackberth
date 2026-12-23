import type { V1PersistentVolume } from "@kubernetes/client-node";
import { apply } from "./apply";
import type { K8sClient } from "./client";

export async function listPersistentVolumes(
  client: K8sClient,
): Promise<V1PersistentVolume[]> {
  const res = await client.core.listPersistentVolume();
  return res.items;
}

// Flip a PV's reclaim policy via server-side apply. Used during cluster
// teardown to convert `Retain` PVs to `Delete` so the underlying Longhorn
// volume gets GC'd when its PVC is removed. SSA scoped to this single
// field, so the csi-provisioner / Longhorn-owned fields stay intact.
export async function patchReclaimPolicy(
  client: K8sClient,
  name: string,
  reclaim: "Retain" | "Delete" | "Recycle",
): Promise<void> {
  await apply(client, {
    apiVersion: "v1",
    kind: "PersistentVolume",
    metadata: { name },
    spec: { persistentVolumeReclaimPolicy: reclaim },
  });
}
