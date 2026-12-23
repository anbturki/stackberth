// Pure derivation of our `service_deploy.status` from a Deployment's
// observed K8s status. Source-validated against
// node_modules/@kubernetes/client-node/dist/gen/models/V1Deployment.d.ts
// (v1.4.0) and the upstream K8s docs on Deployment conditions.

import {
  DEPLOY_STATUS,
  type ServiceDeployStatus,
} from "@aliturki/stackberth-common/schemas";
import type { V1Deployment } from "@kubernetes/client-node";

export type DerivedDeployState = {
  status: ServiceDeployStatus;
  message: string | null;
};

// The raw K8s condition text embeds pod/node/ReplicaSet/namespace/quota detail,
// so it must never become deploy.statusMessage (which surfaces in the tenant
// runtime pill + the agent's deploy view). Map to a product phrase; a quota /
// admission rejection is the metering feature's own failure mode, surfaced as a
// plan-limit message. Operators read the raw condition from the informer logs.
function replicaFailureMessage(raw: string | undefined): string {
  if (raw && /quota|forbidden|limitrange|insufficient/i.test(raw)) {
    return "Reached the plan's resource limit.";
  }
  return "Could not start instances.";
}

export function deriveDeployState(
  deployment: V1Deployment | undefined,
): DerivedDeployState {
  if (!deployment) return { status: DEPLOY_STATUS.SYNCING, message: null };

  const status = deployment.status;
  const conditions = status?.conditions ?? [];
  const find = (type: string) => conditions.find((c) => c.type === type);

  const replicaFailure = find("ReplicaFailure");
  if (replicaFailure?.status === "True") {
    return {
      status: DEPLOY_STATUS.FAILED,
      message: replicaFailureMessage(replicaFailure.message),
    };
  }

  const progressing = find("Progressing");
  if (
    progressing?.status === "False" &&
    progressing.reason === "ProgressDeadlineExceeded"
  ) {
    return {
      status: DEPLOY_STATUS.FAILED,
      message: "Timed out before becoming healthy.",
    };
  }

  // Desired zero replicas is a deliberate idle state: KEDA scale-to-zero or a
  // kube-green sleep window set it. We never synthesize replicas:0 ourselves
  // (scale-to-zero omits the field, defaulting to 1), so desired 0 on a managed
  // Deployment always means "an autoscaler put it to sleep", never mid-deploy.
  // Checked after hard failures so a genuine ReplicaFailure still wins.
  if (deployment.spec?.replicas === 0) {
    return { status: DEPLOY_STATUS.IDLE, message: null };
  }

  const available = find("Available");
  if (available?.status === "True" && (status?.readyReplicas ?? 0) >= 1) {
    return { status: DEPLOY_STATUS.HEALTHY, message: null };
  }

  return { status: DEPLOY_STATUS.SYNCING, message: null };
}

// Whether the deploy-status informer should overwrite `current` with the freshly
// derived `next`. FAILED/SUPERSEDED are frozen forever (a new push starts a new
// row). A settled HEALTHY row is held against transient re-derivations, with one
// exception: it may flip to IDLE when an autoscaler scales the workload to zero.
// IDLE is itself live, so it advances freely as the app wakes.
export function shouldAdvanceDeployStatus(
  current: ServiceDeployStatus,
  next: ServiceDeployStatus,
): boolean {
  if (current === next) return false;
  if (
    current === DEPLOY_STATUS.FAILED ||
    current === DEPLOY_STATUS.SUPERSEDED
  ) {
    return false;
  }
  if (current === DEPLOY_STATUS.HEALTHY) return next === DEPLOY_STATUS.IDLE;
  return true;
}
