import { apply, deleteObject } from "../k8s/apply";
import type { K8sClient } from "../k8s/client";
import {
  LONGHORN_API_VERSION,
  LONGHORN_SYSTEM_NAMESPACE,
  type LonghornVolume,
} from "./types";

export async function listVolumesByNamespace(
  client: K8sClient,
  hostNamespace: string,
): Promise<LonghornVolume[]> {
  const res = await client.objects.list<LonghornVolume>(
    LONGHORN_API_VERSION,
    "Volume",
    LONGHORN_SYSTEM_NAMESPACE,
  );
  return res.items.filter(
    (v) => v.status?.kubernetesStatus?.namespace === hostNamespace,
  );
}

// Strip finalizers via SSA (so the controller can GC) then delete. Idempotent.
export async function forceDeleteVolume(
  client: K8sClient,
  name: string,
): Promise<void> {
  await apply(client, {
    apiVersion: LONGHORN_API_VERSION,
    kind: "Volume",
    metadata: { name, namespace: LONGHORN_SYSTEM_NAMESPACE, finalizers: [] },
  }).catch(() => {});
  await deleteObject(client, {
    apiVersion: LONGHORN_API_VERSION,
    kind: "Volume",
    name,
    namespace: LONGHORN_SYSTEM_NAMESPACE,
  });
}
