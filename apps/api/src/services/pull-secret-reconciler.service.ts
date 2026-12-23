// Keeps a fresh kubernetes.io/dockerconfigjson Secret (stackberth-registry-pull)
// in every managed namespace on every active host cluster, so kubelet can pull
// tenant images from the per-tenant zot (bearer-required). The synthesized
// Deployment references this Secret by name; this reconciler makes that
// reference resolve and rotates the 24h token every 30 min.

import { HOST_CLUSTER_BOOTSTRAP_STATE } from "@aliturki/stackberth-common/constants";
import { k8s } from "@aliturki/stackberth-core/clients";
import { NAMESPACE_ORG_LABEL } from "@aliturki/stackberth-core/manifest";
import {
  type HostClusterRow,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";
import { ensurePullSecret, resolveRegistry } from "./registry";

const INITIAL_DELAY_MS = 5_000;
const RECONCILE_INTERVAL_MS = 30 * 60 * 1000;
const MANAGED_BY_SELECTOR = "app.kubernetes.io/managed-by=stackberth-console";

let started = false;

export function startPullSecretReconciler(): void {
  if (started) return;
  started = true;
  setTimeout(() => {
    void runOnce().catch((err: unknown) =>
      console.error(
        "[pull-secret-reconciler] initial pass failed",
        errorMessage(err),
      ),
    );
  }, INITIAL_DELAY_MS);
  setInterval(() => {
    void runOnce().catch((err: unknown) =>
      console.error(
        "[pull-secret-reconciler] periodic pass failed",
        errorMessage(err),
      ),
    );
  }, RECONCILE_INTERVAL_MS);
}

// Refresh the pull Secret in every console-managed namespace on one host
// cluster. Also called externally (admin refresh, post-bootstrap).
export async function reconcileHostCluster(
  hostCluster: HostClusterRow,
): Promise<void> {
  const client = await getHostClusterRegistry().get(hostCluster.id);
  const resolved = await resolveRegistry(hostCluster);
  const namespaces = await k8s.listNamespaces(client, {
    labelSelector: MANAGED_BY_SELECTOR,
  });
  for (const ns of namespaces) {
    const name = ns.metadata?.name;
    const orgId = ns.metadata?.labels?.[NAMESPACE_ORG_LABEL];
    if (!name || !orgId) continue;
    await ensurePullSecret(client, name, orgId, resolved).catch(
      (err: unknown) =>
        console.warn(
          "[pull-secret-reconciler] ensurePullSecret failed",
          name,
          errorMessage(err),
        ),
    );
  }
}

async function runOnce(): Promise<void> {
  const hostClusters = await hostClustersRepository.listAll();
  for (const hostCluster of hostClusters) {
    if (hostCluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active) {
      continue;
    }
    await reconcileHostCluster(hostCluster).catch((err: unknown) =>
      console.warn(
        "[pull-secret-reconciler] reconcileHostCluster failed",
        hostCluster.id,
        errorMessage(err),
      ),
    );
  }
}
