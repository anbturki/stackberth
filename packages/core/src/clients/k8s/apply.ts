// Server-side apply + delete for arbitrary K8s objects. Used by intents
// to materialise resources on the host (ArgoCD Applications, cluster
// Secrets, host-side NetworkPolicies) and inside provisioned vClusters
// (PSS labels, ResourceQuota, LimitRange).
//
// `apply` uses server-side apply (SSA) so re-applying is idempotent and
// concurrent field managers don't fight. Field manager string is fixed
// per intent for traceable ownership.

import { type KubernetesObject, PatchStrategy } from "@kubernetes/client-node";
import type { K8sClient } from "./client";

export const STACKBERTH_FIELD_MANAGER = "stackberth-console";

// Server-side apply. Returns the live object after apply.
export async function apply<T extends KubernetesObject>(
  client: K8sClient,
  obj: T,
  options: { fieldManager?: string; force?: boolean } = {},
): Promise<T> {
  const fieldManager = options.fieldManager ?? STACKBERTH_FIELD_MANAGER;
  // Force is required when this manager wants to take ownership of a field
  // currently owned by another manager (e.g., the operator reconciling the
  // same Application). Default true keeps re-applies safe.
  const force = options.force ?? true;
  return await client.objects.patch(
    obj,
    undefined,
    undefined,
    fieldManager,
    force,
    PatchStrategy.ServerSideApply,
  );
}

// Delete by GVK + name (+ optional namespace). Idempotent: a 404 is
// treated as success.
export async function deleteObject(
  client: K8sClient,
  spec: {
    apiVersion: string;
    kind: string;
    name: string;
    namespace?: string;
  },
): Promise<{ deleted: boolean }> {
  try {
    await client.objects.delete({
      apiVersion: spec.apiVersion,
      kind: spec.kind,
      metadata: { name: spec.name, namespace: spec.namespace },
    });
    return { deleted: true };
  } catch (err: unknown) {
    if (isNotFound(err)) return { deleted: false };
    throw err;
  }
}

// Read by GVK + name. Returns null on 404.
export async function getObject<T extends KubernetesObject = KubernetesObject>(
  client: K8sClient,
  spec: {
    apiVersion: string;
    kind: string;
    name: string;
    namespace?: string;
  },
): Promise<T | null> {
  try {
    const res = await client.objects.read({
      apiVersion: spec.apiVersion,
      kind: spec.kind,
      metadata: { name: spec.name, namespace: spec.namespace },
    });
    return res as T;
  } catch (err: unknown) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

export function isNotFound(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { code?: number; statusCode?: number };
  return e.code === 404 || e.statusCode === 404;
}
