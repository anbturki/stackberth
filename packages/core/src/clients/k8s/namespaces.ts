// Server-side-apply a Namespace. Idempotent: re-applying the same
// constant object body is a no-op via the stackberth-console field manager.

import type { V1Namespace } from "@kubernetes/client-node";
import { apply } from "./apply";
import type { K8sClient } from "./client";

export async function ensureNamespace(
  client: K8sClient,
  name: string,
): Promise<void> {
  await apply(client, {
    apiVersion: "v1",
    kind: "Namespace",
    metadata: { name },
  });
}

export async function listNamespaces(
  client: K8sClient,
  opts: { labelSelector?: string } = {},
): Promise<V1Namespace[]> {
  const res = await client.core.listNamespace({
    labelSelector: opts.labelSelector,
  });
  return res.items;
}
