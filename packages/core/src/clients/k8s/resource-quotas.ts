import type { V1ResourceQuota } from "@kubernetes/client-node";
import type { K8sClient } from "./client";

// Read the live ResourceQuota objects in a namespace (status.hard + status.used).
// Read-only: used by the rollout headroom audit and the admin usage view; the
// deploy path writes quotas via apply(), never through here.
export async function listNamespacedResourceQuotas(
  client: K8sClient,
  namespace: string,
): Promise<V1ResourceQuota[]> {
  const res = await client.core.listNamespacedResourceQuota({ namespace });
  return res.items;
}
