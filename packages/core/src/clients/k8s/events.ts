import type { CoreV1Event } from "@kubernetes/client-node";
import type { K8sClient } from "./client";

export async function listNamespacedEvents(
  client: K8sClient,
  namespace: string,
): Promise<CoreV1Event[]> {
  const res = await client.core.listNamespacedEvent({ namespace });
  return res.items;
}
