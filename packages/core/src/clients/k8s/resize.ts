// In-place pod resource resize via the `resize` subresource
// (InPlacePodVerticalScaling; beta and on-by-default since k8s 1.33, so live on
// the K3s 1.34 fleet). Resizing a running container avoids the rolling restart a
// Deployment-template change would cause. The capacity reconciler owns the
// durable desired state (the service row); this only mutates the live pod.

import type { K8sClient } from "./client";

export const CAPACITY_FIELD_MANAGER = "stackberth-console-capacity";

// Fields to set on the container. Memory stays Guaranteed (request == limit) per
// the core principle; CPU gets a request only, never a limit. Absent fields are
// left as-is (e.g. CPU is skipped when an HPA owns it and KRR returns no value).
export type PodResizeResources = {
  requestsCpu?: string;
  limitsMemory?: string;
};

type JsonPatchOp = { op: "replace"; path: string; value: string };

// The SDK's patchNamespacedPodResize negotiates JSON Patch, so the body is an
// op list. The container is addressed by its index in the pod's spec (resolved
// by the caller from the live pod) rather than by name, so an injected sidecar
// can't shift the target. Only paths the Deployment synth always sets are
// touched, so "replace" never hits a missing path.
export async function resizePodContainer(
  client: K8sClient,
  input: {
    namespace: string;
    podName: string;
    containerIndex: number;
    resources: PodResizeResources;
  },
): Promise<void> {
  const ops = buildResizeOps(input.containerIndex, input.resources);
  if (ops.length === 0) return;
  await client.core.patchNamespacedPodResize({
    name: input.podName,
    namespace: input.namespace,
    body: ops,
    fieldManager: CAPACITY_FIELD_MANAGER,
  });
}

function buildResizeOps(
  containerIndex: number,
  resources: PodResizeResources,
): JsonPatchOp[] {
  const base = `/spec/containers/${containerIndex}/resources`;
  const ops: JsonPatchOp[] = [];
  if (resources.requestsCpu) {
    ops.push({
      op: "replace",
      path: `${base}/requests/cpu`,
      value: resources.requestsCpu,
    });
  }
  if (resources.limitsMemory) {
    ops.push({
      op: "replace",
      path: `${base}/requests/memory`,
      value: resources.limitsMemory,
    });
    ops.push({
      op: "replace",
      path: `${base}/limits/memory`,
      value: resources.limitsMemory,
    });
  }
  return ops;
}
