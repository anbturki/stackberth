// K8s Watch per active host cluster. Promotes service_deploy rows from
// SYNCING -> HEALTHY/FAILED on Deployment status changes, and HEALTHY <-> IDLE
// as an autoscaler scales the workload to/from zero.
//
// Lifecycle mirrors the node/managed-service informers: enumerate active host
// clusters at boot; clusters that reach 'active' later call
// attachHostClusterToDeployStatusInformer() from the handback path; softDelete
// calls the detach symmetrically. So the watch set follows
// host_cluster.bootstrapState without an api restart (the first deploy on a
// freshly-bootstrapped cluster would otherwise stay SYNCING forever).

import { HOST_CLUSTER_BOOTSTRAP_STATE } from "@aliturki/stackberth-common/constants";
import {
  DEPLOY_STATUS,
  type OrgId,
  type ServiceDeployStatus,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  deriveDeployState,
  shouldAdvanceDeployStatus,
} from "@aliturki/stackberth-core/manifest";
import {
  type HostClusterRow,
  hostClustersRepository,
  serviceDeploysRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";

const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by";
const MANAGED_BY_VALUE = "stackberth-console";
const SERVICE_ID_LABEL = "stackberth.dev/service-id";

let started = false;
const stopFnByHost = new Map<string, () => void>();
// Reserves a cluster id across the async attach so a concurrent second call
// (boot enumeration + handback event) cannot open a duplicate watch.
const attachInFlight = new Set<string>();

export function startDeployStatusInformers(): void {
  if (started) return;
  started = true;
  void bootstrap().catch((err: unknown) =>
    console.error(
      "[deploy-status-informer] bootstrap failed",
      errorMessage(err),
    ),
  );
}

export function stopDeployStatusInformers(): void {
  for (const stop of stopFnByHost.values()) stop();
  stopFnByHost.clear();
  started = false;
}

// Subscribe a host cluster's Deployment watch. Idempotent: a second call for an
// already-attached host is a no-op. Called from the handback path when a
// cluster reaches 'active', so new clusters get watched without an api restart.
export async function attachHostClusterToDeployStatusInformer(
  cluster: HostClusterRow,
): Promise<void> {
  if (!started) return;
  if (stopFnByHost.has(cluster.id) || attachInFlight.has(cluster.id)) return;
  if (cluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active) return;
  if (!cluster.kubeconfigEncryptedB64) return;
  attachInFlight.add(cluster.id);
  try {
    const stop = await attachInformer(cluster.id);
    if (!started) {
      stop();
      return;
    }
    stopFnByHost.set(cluster.id, stop);
    console.info("[deploy-status-informer] attached host cluster", {
      hostClusterId: cluster.id,
      hostClusterSlug: cluster.slug,
      watching: stopFnByHost.size,
    });
  } catch (err) {
    console.warn(
      "[deploy-status-informer] attach failed",
      { hostClusterId: cluster.id },
      errorMessage(err),
    );
  } finally {
    attachInFlight.delete(cluster.id);
  }
}

// Stop watching a host cluster. Idempotent. Called from softDelete so the
// watch goes away with the row.
export function detachHostClusterFromDeployStatusInformer(
  hostClusterId: string,
): void {
  const stop = stopFnByHost.get(hostClusterId);
  if (!stop) return;
  try {
    stop();
  } catch (err) {
    console.warn(
      "[deploy-status-informer] stop failed",
      { hostClusterId },
      errorMessage(err),
    );
  }
  stopFnByHost.delete(hostClusterId);
}

async function bootstrap(): Promise<void> {
  const hostClusters = await hostClustersRepository.listAll();
  for (const hc of hostClusters) {
    await attachHostClusterToDeployStatusInformer(hc);
  }
  console.info(
    `[deploy-status-informer] watching ${stopFnByHost.size} cluster(s)`,
  );
}

async function attachInformer(hostClusterId: string): Promise<() => void> {
  const client = await getHostClusterRegistry().get(hostClusterId);
  return k8s.watchDeployments(
    client.kc,
    (type, deployment) => {
      void handleEvent(type, deployment).catch((err: unknown) =>
        console.warn(
          "[deploy-status-informer] handle event failed",
          { hostClusterId, type },
          errorMessage(err),
        ),
      );
    },
    (err) =>
      console.warn(
        "[deploy-status-informer] watch stream error",
        { hostClusterId },
        errorMessage(err),
      ),
  );
}

async function handleEvent(
  type: k8s.WatchEventType,
  deployment: k8s.V1Deployment,
): Promise<void> {
  if (type === "DELETED") return;
  const labels = deployment.metadata?.labels ?? {};
  if (labels[MANAGED_BY_LABEL] !== MANAGED_BY_VALUE) return;
  const serviceId = labels[SERVICE_ID_LABEL];
  if (!serviceId) return;

  const next = deriveDeployState(deployment);
  const row =
    await serviceDeploysRepository.findLatestForServiceAnyOrg(serviceId);
  if (!row) return;
  if (
    !shouldAdvanceDeployStatus(row.status as ServiceDeployStatus, next.status)
  )
    return;

  // The tenant-facing statusMessage is a product phrase (deriveDeployState
  // drops the raw condition text); keep the raw k8s conditions in the operator
  // log so SREs can still diagnose a failed rollout.
  if (next.status === DEPLOY_STATUS.FAILED) {
    console.info("[deploy-status-informer] deploy failed", {
      serviceId,
      conditions: deployment.status?.conditions,
    });
  }

  await serviceDeploysRepository.updateStatus(
    row.id,
    row.organizationId as OrgId,
    {
      status: next.status,
      statusMessage: next.message,
    },
  );
}
