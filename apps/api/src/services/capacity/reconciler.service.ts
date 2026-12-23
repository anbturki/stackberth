// Capacity allocate loop: run a KRR scan on a host cluster, map each
// recommendation back to its console service via the Deployment's ownership
// labels, and apply the right-sized CPU request / memory limit both durably (the
// service row, source of truth for the next deploy) and immediately (in-place
// pod resize, no restart). Recommend-to-apply is single-authored here so nothing
// fights the console over the workload's resources.
//
// Two triggers: an on-demand admin call (reconcile_capacity MCP tool /
// admin route), and a gated per-cluster tick that opts in via
// host_cluster.capacityAutosizeMode. Both share reconcileCapacityForHostCluster;
// dryRun stops before any mutation so a caller can preview the plan.

import {
  CAPACITY_AUTOSIZE_MODE,
  HOST_CLUSTER_BOOTSTRAP_STATE,
} from "@aliturki/stackberth-common/constants";
import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  NAMESPACE_ORG_LABEL,
  SERVICE_OWNERSHIP_LABEL,
} from "@aliturki/stackberth-core/manifest";
import {
  type HostClusterRow,
  hostClustersRepository,
  servicesRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../../lib/errors";
import type { HostClusterK8sClient } from "../../lib/host-cluster-registry";
import { getHostClusterRegistry } from "../../lib/host-cluster-registry";
import { runKrrScan } from "../krr-recommend.service";
import { resolvePlanCatalog } from "../plan-catalog";
import {
  ceilingFromPlan,
  decideServiceSizing,
  type SizingPatch,
} from "./right-size";

// KRR reads Prometheus time-series, so a scan is only meaningful with hours of
// history; a slow cadence keeps the per-tick Job cost negligible.
const TICK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export type CapacityChange = {
  serviceId: string;
  slug: string;
  orgId: string;
  namespace: string;
  container: string;
  patch: SizingPatch;
  from: { cpu: string | null; memory: string | null };
};

export type CapacityPlan = {
  hostClusterId: string;
  scanned: number;
  changes: CapacityChange[];
};

export type CapacityReconcileResult = CapacityPlan & {
  dryRun: boolean;
  applied: number;
  resizeFailed: number;
};

// Scan + decide, no mutation. The current CPU/mem carried on each change is read
// from the service row so a dry-run caller sees the before -> after.
export async function planCapacityForHostCluster(
  hostCluster: HostClusterRow,
): Promise<CapacityPlan> {
  const report = await runKrrScan(hostCluster);
  const changes: CapacityChange[] = [];
  // Tier ceiling: the right-sizer must never recommend above the tenant's
  // plan envelope. Resolve through the same port the deploy path uses so the
  // ceiling can't diverge from the quota actually enforced on the namespace.
  const ceiling = ceilingFromPlan(resolvePlanCatalog({ hostCluster }));

  for (const scan of report.scans) {
    const serviceId = scan.object.labels?.[SERVICE_OWNERSHIP_LABEL];
    const orgId = scan.object.labels?.[NAMESPACE_ORG_LABEL];
    if (scan.object.kind !== "Deployment" || !serviceId || !orgId) continue;
    // Label-derived orgId must own serviceId: getById is org-scoped, and
    // tenants can't set labels in our namespaces, so the mapping is isolated.
    const service = await servicesRepository.getById(serviceId, orgId as OrgId);
    if (!service || service.deletedAt) continue;
    const decision = decideServiceSizing(scan, ceiling);
    if (!decision.changed) continue;
    changes.push({
      serviceId,
      slug: service.slug,
      orgId,
      namespace: scan.object.namespace,
      container: scan.object.container,
      patch: decision.patch,
      from: {
        cpu: service.cpu,
        memory: service.memory,
      },
    });
  }

  return {
    hostClusterId: hostCluster.id,
    scanned: report.scans.length,
    changes,
  };
}

// Persist desired state first (the row is the source of truth for the next
// deploy, so a resize failure still converges on the following tick/deploy),
// then best-effort in-place resize the running pods.
export async function applyCapacityPlan(
  hostCluster: HostClusterRow,
  plan: CapacityPlan,
): Promise<{ applied: number; resizeFailed: number }> {
  if (plan.changes.length === 0) return { applied: 0, resizeFailed: 0 };
  const client = await getHostClusterRegistry().get(hostCluster.id);
  let applied = 0;
  let resizeFailed = 0;

  for (const change of plan.changes) {
    await servicesRepository.updateSizing(
      change.serviceId,
      change.orgId as OrgId,
      change.patch,
    );
    applied++;
    try {
      await resizeRunningPods(client, change);
    } catch (err) {
      // Row already persisted; a failed live resize converges next tick/deploy.
      resizeFailed++;
      console.warn(
        "[capacity] in-place resize failed",
        hostCluster.id,
        change.serviceId,
        errorMessage(err),
      );
    }
  }

  return { applied, resizeFailed };
}

export async function reconcileCapacityForHostCluster(
  hostCluster: HostClusterRow,
  opts: { dryRun?: boolean } = {},
): Promise<CapacityReconcileResult> {
  const dryRun = opts.dryRun ?? false;
  const plan = await planCapacityForHostCluster(hostCluster);
  if (dryRun) return { ...plan, dryRun, applied: 0, resizeFailed: 0 };
  const { applied, resizeFailed } = await applyCapacityPlan(hostCluster, plan);
  return { ...plan, dryRun, applied, resizeFailed };
}

// Gated per-cluster tick. Each active cluster opts in via
// host_cluster.capacityAutosizeMode: `off` skips, `recommend` logs the plan
// without touching pods, `apply` applies. Single-replica today; a multi-replica
// deployment would front this with the build-orchestrator's advisory-lock
// singleton so replicas don't spawn duplicate KRR Jobs.
let tickTimer: ReturnType<typeof setInterval> | null = null;

export function startCapacityAutosizeTick(): void {
  if (tickTimer) return;
  tickTimer = setInterval(() => {
    void runCapacityAutosizeTick().catch((err: unknown) =>
      console.error("[capacity] autosize tick failed", errorMessage(err)),
    );
  }, TICK_INTERVAL_MS);
}

async function runCapacityAutosizeTick(): Promise<void> {
  const clusters = await hostClustersRepository.listAll();
  for (const cluster of clusters) {
    if (cluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active)
      continue;
    const mode = cluster.capacityAutosizeMode;
    if (mode === CAPACITY_AUTOSIZE_MODE.off) continue;
    try {
      const result = await reconcileCapacityForHostCluster(cluster, {
        dryRun: mode === CAPACITY_AUTOSIZE_MODE.recommend,
      });
      if (result.changes.length > 0) {
        console.log(
          `[capacity] ${cluster.slug}: mode=${mode} changes=${result.changes.length} applied=${result.applied} resizeFailed=${result.resizeFailed}`,
        );
      }
    } catch (err) {
      // Per-cluster isolation: one unreachable cluster must not stop the sweep.
      console.error(
        `[capacity] ${cluster.slug}: reconcile failed`,
        errorMessage(err),
      );
    }
  }
}

// Resize every running pod backing this service. The Deployment template still
// carries the prior value until the next deploy (which re-synthesizes from the
// now-updated row); a pod recreated before then is re-resized on the next tick.
async function resizeRunningPods(
  client: HostClusterK8sClient,
  change: CapacityChange,
): Promise<void> {
  const pods = await k8s.listNamespacedPods(client, change.namespace, {
    labelSelector: `${SERVICE_OWNERSHIP_LABEL}=${change.serviceId}`,
  });
  for (const pod of pods) {
    if (pod.status?.phase !== "Running") continue;
    const podName = pod.metadata?.name;
    const containerIndex =
      pod.spec?.containers.findIndex((c) => c.name === change.container) ?? -1;
    if (!podName || containerIndex < 0) continue;
    await k8s.resizePodContainer(client, {
      namespace: change.namespace,
      podName,
      containerIndex,
      // Map the product-named sizing patch to the k8s resize-patch shape.
      resources: {
        requestsCpu: change.patch.cpu,
        limitsMemory: change.patch.memory,
      },
    });
  }
}
