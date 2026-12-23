import type { V1Deployment } from "@kubernetes/client-node";
import type { K8sClient } from "./client";

// Single Deployment read. Returns null on a 404 so callers can treat "not
// applied yet" as absence rather than an error.
export async function readDeployment(
  client: K8sClient,
  namespace: string,
  name: string,
): Promise<V1Deployment | null> {
  try {
    return await client.apps.readNamespacedDeployment({ name, namespace });
  } catch (err) {
    if ((err as { code?: number }).code === 404) return null;
    throw err;
  }
}

// A Deployment whose rollout for its current generation is fully complete:
// the controller has observed the latest spec and every desired replica is
// updated, ready, and available with no old replicas lingering. Distinguishes
// a settled no-op re-apply (promote immediately) from an in-flight rollout
// (leave to the status watch). Desired-zero (autoscaler sleep) also counts as
// settled once the scale-down is observed.
export function isRolloutSettled(deployment: V1Deployment): boolean {
  const desired = deployment.spec?.replicas ?? 1;
  const status = deployment.status;
  if (!status) return false;
  if (status.observedGeneration !== deployment.metadata?.generation)
    return false;
  return (
    (status.updatedReplicas ?? 0) === desired &&
    (status.readyReplicas ?? 0) === desired &&
    (status.availableReplicas ?? 0) === desired &&
    (status.replicas ?? 0) === desired
  );
}
