// K8s Watch per active host cluster. Promotes template_instance.status
// APPLYING -> HEALTHY when readyReplicas matches spec.
//
// Lifecycle mirrors the node/managed-service informers: enumerate active host
// clusters at boot; clusters that reach 'active' later call
// attachHostClusterToTemplateInstanceInformer() from the handback path;
// softDelete calls the detach symmetrically. So the watch set follows
// host_cluster.bootstrapState without an api restart.

import { HOST_CLUSTER_BOOTSTRAP_STATE } from "@aliturki/stackberth-common/constants";
import { TEMPLATE_INSTANCE_STATUS } from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import { TEMPLATE_INSTANCE_OWNERSHIP_LABEL } from "@aliturki/stackberth-core/manifest";
import {
  type HostClusterRow,
  hostClustersRepository,
  templateInstancesRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";

const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by";
const MANAGED_BY_VALUE = "stackberth-console";
const COMPONENT_LABEL = "app.kubernetes.io/component";
const COMPONENT_VALUE = "template-instance";

const TERMINAL_STATUSES = new Set<string>([
  TEMPLATE_INSTANCE_STATUS.HEALTHY,
  TEMPLATE_INSTANCE_STATUS.FAILED,
]);

type WorkloadShape = {
  metadata?: { labels?: Record<string, string> };
  spec?: { replicas?: number };
  status?: { readyReplicas?: number };
};

let started = false;
const stopFnByHost = new Map<string, () => void>();
// Reserves a cluster id across the async attach so a concurrent second call
// (boot enumeration + handback event) cannot open a duplicate watch.
const attachInFlight = new Set<string>();

export function startTemplateInstanceStatusInformers(): void {
  if (started) return;
  started = true;
  void bootstrap().catch((err: unknown) =>
    console.error(
      "[template-instance-status-informer] bootstrap failed",
      errorMessage(err),
    ),
  );
}

export function stopTemplateInstanceStatusInformers(): void {
  for (const stop of stopFnByHost.values()) stop();
  stopFnByHost.clear();
  started = false;
}

// Subscribe a host cluster's Deployment + StatefulSet watches. Idempotent: a
// second call for an already-attached host is a no-op. Called from the handback
// path when a cluster reaches 'active', so new clusters get watched without an
// api restart.
export async function attachHostClusterToTemplateInstanceInformer(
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
    console.info("[template-instance-status-informer] attached host cluster", {
      hostClusterId: cluster.id,
      hostClusterSlug: cluster.slug,
      watching: stopFnByHost.size,
    });
  } catch (err) {
    console.warn(
      "[template-instance-status-informer] attach failed",
      { hostClusterId: cluster.id },
      errorMessage(err),
    );
  } finally {
    attachInFlight.delete(cluster.id);
  }
}

// Stop watching a host cluster. Idempotent. Called from softDelete so the
// watches go away with the row.
export function detachHostClusterFromTemplateInstanceInformer(
  hostClusterId: string,
): void {
  const stop = stopFnByHost.get(hostClusterId);
  if (!stop) return;
  try {
    stop();
  } catch (err) {
    console.warn(
      "[template-instance-status-informer] stop failed",
      { hostClusterId },
      errorMessage(err),
    );
  }
  stopFnByHost.delete(hostClusterId);
}

async function bootstrap(): Promise<void> {
  const hostClusters = await hostClustersRepository.listAll();
  for (const hc of hostClusters) {
    await attachHostClusterToTemplateInstanceInformer(hc);
  }
  console.info(
    `[template-instance-status-informer] watching ${stopFnByHost.size} cluster(s)`,
  );
}

async function attachInformer(hostClusterId: string): Promise<() => void> {
  const client = await getHostClusterRegistry().get(hostClusterId);
  const labelSelector = `${MANAGED_BY_LABEL}=${MANAGED_BY_VALUE},${COMPONENT_LABEL}=${COMPONENT_VALUE}`;
  const stopDeploy = k8s.watchByGVK<WorkloadShape>(
    client.kc,
    { apiVersion: "apps/v1", plural: "deployments", labelSelector },
    (type, obj) => {
      void handleWorkloadEvent(type, obj).catch((err: unknown) =>
        console.warn(
          "[template-instance-status-informer] deploy handle failed",
          errorMessage(err),
        ),
      );
    },
    (err) =>
      console.warn(
        "[template-instance-status-informer] deploy watch error",
        { hostClusterId },
        errorMessage(err),
      ),
  );
  const stopSts = k8s.watchByGVK<WorkloadShape>(
    client.kc,
    { apiVersion: "apps/v1", plural: "statefulsets", labelSelector },
    (type, obj) => {
      void handleWorkloadEvent(type, obj).catch((err: unknown) =>
        console.warn(
          "[template-instance-status-informer] sts handle failed",
          errorMessage(err),
        ),
      );
    },
    (err) =>
      console.warn(
        "[template-instance-status-informer] sts watch error",
        { hostClusterId },
        errorMessage(err),
      ),
  );
  return () => {
    stopDeploy();
    stopSts();
  };
}

async function handleWorkloadEvent(
  type: k8s.WatchEventType,
  obj: WorkloadShape,
): Promise<void> {
  if (type === "DELETED") return;
  const labels = obj.metadata?.labels ?? {};
  const instanceId = labels[TEMPLATE_INSTANCE_OWNERSHIP_LABEL];
  if (!instanceId) return;

  const row = await templateInstancesRepository.findAnyById(instanceId);
  if (!row) return;
  if (row.deletedAt) return;
  if (TERMINAL_STATUSES.has(row.status)) return;

  const desired = obj.spec?.replicas ?? 1;
  const ready = obj.status?.readyReplicas ?? 0;
  if (ready >= desired && desired > 0) {
    await templateInstancesRepository.updateStatus(row.id, {
      status: TEMPLATE_INSTANCE_STATUS.HEALTHY,
      statusMessage: null,
    });
  }
}
