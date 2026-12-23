// One pair of long-lived K8s Watches per active host cluster, promoting
// `managed_service.status` SYNCING -> HEALTHY/FAILED off the operator's state:
//   - CNPG `Cluster` CRs (postgres)
//   - `StatefulSet` objects labeled `component=valkey`
//
// Lifecycle mirrors the node informer: enumerate active host clusters at boot;
// clusters that reach 'active' later call attachHostClusterToManagedServiceInformer()
// from the handback path; softDelete calls the detach symmetrically. So the
// watch set follows host_cluster.bootstrapState without an api restart. Events
// carry the globally-unique SERVICE_OWNERSHIP_LABEL, so the handler resolves
// the owning row regardless of which cluster streamed the event.

import { HOST_CLUSTER_BOOTSTRAP_STATE } from "@aliturki/stackberth-common/constants";
import {
  MANAGED_SERVICE_KIND,
  MANAGED_SERVICE_STATUS,
  type OrgId,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  postgres,
  SERVICE_OWNERSHIP_LABEL,
  valkey,
} from "@aliturki/stackberth-core/manifest";
import {
  type HostClusterRow,
  hostClustersRepository,
  type ManagedServiceRow,
  managedServicesRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";
import {
  applyManagedServiceEnvVars,
  listProjectServicesForInjection,
  resolveTargetServiceIds,
} from "./managed-service-env-injector.service";

const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by";
const MANAGED_BY_VALUE = "stackberth-console";
const COMPONENT_LABEL = "app.kubernetes.io/component";
const VALKEY_COMPONENT = "valkey";

type ValkeyStatefulSetWatchShape = {
  apiVersion?: string;
  kind?: string;
  metadata?: {
    name?: string;
    namespace?: string;
    labels?: Record<string, string>;
  };
  spec?: { replicas?: number };
  status?: { readyReplicas?: number };
};

const TERMINAL_STATUSES = new Set<string>([
  MANAGED_SERVICE_STATUS.HEALTHY,
  MANAGED_SERVICE_STATUS.FAILED,
  MANAGED_SERVICE_STATUS.SUPERSEDED,
]);

let started = false;
const stopFnByHost = new Map<string, () => void>();
// Reserves a cluster id across the async attach so a concurrent second call
// (boot enumeration + handback event) cannot open a duplicate watch pair.
const attachInFlight = new Set<string>();

export function startManagedServiceStatusInformer(): void {
  if (started) return;
  started = true;
  void bootstrap().catch((err: unknown) =>
    console.error(
      "[managed-service-status-informer] bootstrap failed",
      errorMessage(err),
    ),
  );
}

export function stopManagedServiceStatusInformer(): void {
  for (const stop of stopFnByHost.values()) stop();
  stopFnByHost.clear();
  started = false;
}

// Subscribe a host cluster's CNPG + Valkey watches. Idempotent: a second call
// for an already-attached host is a no-op. Called from the handback path when a
// cluster reaches 'active', so new clusters get watched without an api restart.
export async function attachHostClusterToManagedServiceInformer(
  cluster: HostClusterRow,
): Promise<void> {
  if (!started) return;
  if (stopFnByHost.has(cluster.id) || attachInFlight.has(cluster.id)) return;
  if (cluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active) return;
  if (!cluster.kubeconfigEncryptedB64) return;
  attachInFlight.add(cluster.id);
  try {
    const stop = await attachWatches(cluster);
    if (!started) {
      stop();
      return;
    }
    stopFnByHost.set(cluster.id, stop);
    console.info("[managed-service-status-informer] attached host cluster", {
      hostClusterId: cluster.id,
      hostClusterSlug: cluster.slug,
      watching: stopFnByHost.size,
    });
  } catch (err) {
    console.warn(
      "[managed-service-status-informer] attach failed",
      { hostClusterId: cluster.id },
      errorMessage(err),
    );
  } finally {
    attachInFlight.delete(cluster.id);
  }
}

// Stop watching a host cluster. Idempotent. Called from softDelete so the
// watches go away with the row.
export function detachHostClusterFromManagedServiceInformer(
  hostClusterId: string,
): void {
  const stop = stopFnByHost.get(hostClusterId);
  if (!stop) return;
  try {
    stop();
  } catch (err) {
    console.warn(
      "[managed-service-status-informer] stop failed",
      { hostClusterId },
      errorMessage(err),
    );
  }
  stopFnByHost.delete(hostClusterId);
}

async function bootstrap(): Promise<void> {
  const clusters = await hostClustersRepository.listAll();
  for (const cluster of clusters) {
    await attachHostClusterToManagedServiceInformer(cluster);
  }
  console.info(
    `[managed-service-status-informer] watching ${stopFnByHost.size} host cluster(s)`,
  );
}

async function attachWatches(cluster: HostClusterRow): Promise<() => void> {
  const kc = (await getHostClusterRegistry().get(cluster.id)).kc;
  const stopCnpg = k8s.watchByGVK<postgres.CnpgCluster>(
    kc,
    {
      apiVersion: "postgresql.cnpg.io/v1",
      plural: "clusters",
      labelSelector: `${MANAGED_BY_LABEL}=${MANAGED_BY_VALUE}`,
    },
    (type, obj) => {
      void handleCnpgEvent(type, obj).catch((err: unknown) =>
        console.warn(
          "[managed-service-status-informer] cnpg handle failed",
          { hostClusterId: cluster.id, type, name: obj.metadata?.name },
          errorMessage(err),
        ),
      );
    },
    (err) =>
      console.warn(
        "[managed-service-status-informer] cnpg watch error",
        { hostClusterId: cluster.id },
        errorMessage(err),
      ),
  );

  const stopValkey = k8s.watchByGVK<ValkeyStatefulSetWatchShape>(
    kc,
    {
      apiVersion: "apps/v1",
      plural: "statefulsets",
      labelSelector: `${MANAGED_BY_LABEL}=${MANAGED_BY_VALUE},${COMPONENT_LABEL}=${VALKEY_COMPONENT}`,
    },
    (type, sts) => {
      void handleValkeyEvent(type, sts).catch((err: unknown) =>
        console.warn(
          "[managed-service-status-informer] valkey handle failed",
          { hostClusterId: cluster.id, type, name: sts.metadata?.name },
          errorMessage(err),
        ),
      );
    },
    (err) =>
      console.warn(
        "[managed-service-status-informer] valkey watch error",
        { hostClusterId: cluster.id },
        errorMessage(err),
      ),
  );

  return () => {
    stopCnpg();
    stopValkey();
  };
}

async function handleCnpgEvent(
  type: k8s.WatchEventType,
  cluster: postgres.CnpgCluster,
): Promise<void> {
  if (type === "DELETED") return;

  const labels = cluster.metadata?.labels ?? {};
  const managedServiceId = labels[SERVICE_OWNERSHIP_LABEL];
  if (!managedServiceId) return;

  const row = await managedServicesRepository.findAnyById(managedServiceId);
  if (!row) return;
  if (row.deletedAt) return;
  if (TERMINAL_STATUSES.has(row.status)) return;

  const next = postgres.derivePostgresState(cluster.status);
  await applyDerivedState(row, next, MANAGED_SERVICE_KIND.POSTGRES);
}

async function handleValkeyEvent(
  type: k8s.WatchEventType,
  sts: ValkeyStatefulSetWatchShape,
): Promise<void> {
  if (type === "DELETED") return;

  const labels = sts.metadata?.labels ?? {};
  const managedServiceId = labels[SERVICE_OWNERSHIP_LABEL];
  if (!managedServiceId) return;

  const row = await managedServicesRepository.findAnyById(managedServiceId);
  if (!row) return;
  if (row.deletedAt) return;
  if (TERMINAL_STATUSES.has(row.status)) return;

  const next = valkey.deriveValkeyState({
    spec: sts.spec,
    status: sts.status,
  });
  await applyDerivedState(row, next, MANAGED_SERVICE_KIND.REDIS);
}

async function applyDerivedState(
  row: ManagedServiceRow,
  next: { status: string; message: string | null },
  expectedKind: string,
): Promise<void> {
  if (row.status === next.status && row.statusMessage === next.message) return;

  await managedServicesRepository.updateStatus(row.id, {
    status: next.status as ManagedServiceRow["status"],
    statusMessage: next.message,
  });

  const becameHealthy =
    row.status !== MANAGED_SERVICE_STATUS.HEALTHY &&
    next.status === MANAGED_SERVICE_STATUS.HEALTHY;
  if (becameHealthy && row.kind === expectedKind) {
    void injectEnvVars(row).catch((err) =>
      console.warn(
        "[managed-service-status-informer] env-var inject failed",
        { rowId: row.id, kind: row.kind },
        errorMessage(err),
      ),
    );
  }
}

async function injectEnvVars(row: ManagedServiceRow): Promise<void> {
  const services = await listProjectServicesForInjection(
    row.projectId,
    row.organizationId as OrgId,
  );
  const targets = resolveTargetServiceIds(row, services);
  await applyManagedServiceEnvVars(row, targets);
}
