// One long-lived K8s Watch per host cluster, on v1.Node. Pushes Ready
// condition + lastSeenAt into cluster_node so the admin UI reflects which
// agents are actually online without polling.
//
// Lifecycle: at boot we enumerate active host clusters. New clusters that
// transition to active later call attachHostCluster() from the handback
// service; cluster softDelete calls detachHostCluster() symmetrically. So
// the watch set follows host_cluster.bootstrapState without needing an api
// restart.

import { HOST_CLUSTER_BOOTSTRAP_STATE } from "@aliturki/stackberth-common/constants";
import {
  CLUSTER_NODE_JOIN_STATE,
  CLUSTER_NODE_ROLE,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  type ClusterNodeRow,
  clusterNodesRepository,
  type HostClusterRow,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import { isUniqueViolation } from "../lib/db-errors";
import { errorMessage } from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";
import { APISERVER_TIMEOUT_MS, withTimeout } from "../lib/with-timeout";
import { syncHostClusterAppDns } from "./host-cluster-app-dns.service";

let started = false;
const stopFnByHost = new Map<string, () => void>();
// Reserves a cluster id across the async attach so a concurrent second call
// (boot enumeration + handback event) cannot open a duplicate watch.
const attachInFlight = new Set<string>();

// Sustained-failure detection: when the apiserver becomes unreachable (VM
// destroyed, SG closed, etc.), the watch stream errors repeatedly with no
// events. After HOST_DOWN_THRESHOLD_MS of continuous errors, bulk-mark every
// node row for that host as notReady so the operator sees the cluster is
// gone instead of stale "ready" rows from the last successful watch.
const HOST_DOWN_THRESHOLD_MS = 5 * 60_000;
const hostFirstErrorAt = new Map<string, number>();
const hostMarkedDown = new Set<string>();

export function startClusterNodeStatusInformers(): void {
  if (started) return;
  started = true;
  void bootstrap().catch((err: unknown) =>
    console.error(
      "[cluster-node-status-informer] bootstrap failed",
      errorMessage(err),
    ),
  );
}

export function stopClusterNodeStatusInformers(): void {
  for (const stop of stopFnByHost.values()) stop();
  stopFnByHost.clear();
  started = false;
}

// Subscribe to a host cluster's node watch. Idempotent: a second call for an
// already-attached host is a no-op. Called from the handback service when a
// cluster transitions to 'active', so new clusters get watched without an
// api restart.
export async function attachHostClusterToNodeInformer(
  cluster: HostClusterRow,
): Promise<void> {
  if (!started) return;
  if (stopFnByHost.has(cluster.id) || attachInFlight.has(cluster.id)) return;
  if (cluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active) return;
  if (!cluster.kubeconfigEncryptedB64) return;
  attachInFlight.add(cluster.id);
  try {
    const stop = await attachInformer(cluster);
    if (!started) {
      stop();
      return;
    }
    stopFnByHost.set(cluster.id, stop);
    console.info("[cluster-node-status-informer] attached host cluster", {
      hostClusterId: cluster.id,
      hostClusterSlug: cluster.slug,
      watching: stopFnByHost.size,
    });
  } catch (err) {
    console.warn(
      "[cluster-node-status-informer] attach failed",
      { hostClusterId: cluster.id },
      errorMessage(err),
    );
  } finally {
    attachInFlight.delete(cluster.id);
  }
}

// Stop watching a host cluster. Idempotent. Called from softDelete so the
// watch + its bookkeeping go away with the row.
export function detachHostClusterFromNodeInformer(hostClusterId: string): void {
  const stop = stopFnByHost.get(hostClusterId);
  if (!stop) return;
  try {
    stop();
  } catch (err) {
    console.warn(
      "[cluster-node-status-informer] stop failed",
      { hostClusterId },
      errorMessage(err),
    );
  }
  stopFnByHost.delete(hostClusterId);
  hostFirstErrorAt.delete(hostClusterId);
  hostMarkedDown.delete(hostClusterId);
}

export type ClusterNodeReconcile = {
  seen: number;
  changed: number;
  failed: number;
  skipped: boolean;
};

// One-shot pull equivalent of the watch. The watch can miss transitions (api
// restart, stream error window) and a join that dies mid-stage posts no
// completion event of its own, so remediate re-derives the rows from the
// cluster. Per-node isolation matches remediate's contract that one failure
// still lets the rest run.
export async function reconcileClusterNodes(
  hostClusterId: string,
): Promise<ClusterNodeReconcile> {
  const cluster = await hostClustersRepository.getById(hostClusterId);
  if (
    !cluster ||
    cluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active ||
    !cluster.kubeconfigEncryptedB64
  ) {
    return { seen: 0, changed: 0, failed: 0, skipped: true };
  }

  const client = await getHostClusterRegistry().get(hostClusterId);
  const nodes = await withTimeout(
    k8s.listNodes(client),
    APISERVER_TIMEOUT_MS,
    "listNodes",
  );

  const settled = await Promise.allSettled(
    nodes.map((node) => upsertNamedNode(hostClusterId, node)),
  );

  let changed = 0;
  let failed = 0;
  for (const result of settled) {
    if (result.status === "rejected") {
      failed++;
      console.warn("[cluster-node-status-informer] reconcile node failed", {
        hostClusterId,
        err: errorMessage(result.reason),
      });
      continue;
    }
    if (result.value) changed++;
  }
  changed += await markVanishedNodesNotReady(hostClusterId, nodes);

  return { seen: nodes.length, changed, failed, skipped: false };
}

function isNamed(name: string | undefined): name is string {
  return Boolean(name);
}

// A Node with no name cannot be matched to a row, so it is skipped rather than
// failed - it would otherwise show up as a reconcile failure the operator
// cannot act on.
async function upsertNamedNode(
  hostClusterId: string,
  node: k8s.V1Node,
): Promise<boolean> {
  const name = node.metadata?.name;
  if (!name) return false;
  return upsertNodeRow(hostClusterId, name, node);
}

// The pull path only sees nodes that still exist, so a node deleted while
// nothing was watching would keep a row claiming 'ready' forever. Rows still
// 'joining' are left alone - they legitimately have no node yet.
async function markVanishedNodesNotReady(
  hostClusterId: string,
  nodes: k8s.V1Node[],
): Promise<number> {
  const liveNames = nodes.map((n) => n.metadata?.name).filter(isNamed);
  const live = new Set(liveNames);
  const rows = await clusterNodesRepository.listByHostCluster(hostClusterId);
  let changed = 0;
  for (const row of rows) {
    if (live.has(row.k3sNodeName ?? row.hostname)) continue;
    if (
      row.joinState === CLUSTER_NODE_JOIN_STATE.joining ||
      row.joinState === CLUSTER_NODE_JOIN_STATE.notReady
    ) {
      continue;
    }
    await clusterNodesRepository.update(row.id, {
      joinState: CLUSTER_NODE_JOIN_STATE.notReady,
    });
    changed++;
  }
  return changed;
}

async function bootstrap(): Promise<void> {
  const clusters = await hostClustersRepository.listAll();
  for (const cluster of clusters) {
    await attachHostClusterToNodeInformer(cluster);
  }
  console.info(
    `[cluster-node-status-informer] watching ${stopFnByHost.size} host cluster(s)`,
  );
}

async function attachInformer(cluster: HostClusterRow): Promise<() => void> {
  const client = await getHostClusterRegistry().get(cluster.id);
  return k8s.watchNodes(
    client.kc,
    (type, node) => {
      hostFirstErrorAt.delete(cluster.id);
      hostMarkedDown.delete(cluster.id);
      void handleEvent(cluster.id, type, node).catch((err: unknown) =>
        console.warn(
          "[cluster-node-status-informer] handle event failed",
          { hostClusterId: cluster.id, type },
          errorMessage(err),
        ),
      );
    },
    (err) => {
      console.warn(
        "[cluster-node-status-informer] watch stream error",
        { hostClusterId: cluster.id },
        errorMessage(err),
      );
      onWatchError(cluster.id);
    },
  );
}

function onWatchError(hostClusterId: string): void {
  const now = Date.now();
  const first = hostFirstErrorAt.get(hostClusterId);
  if (!first) {
    hostFirstErrorAt.set(hostClusterId, now);
    return;
  }
  if (
    now - first < HOST_DOWN_THRESHOLD_MS ||
    hostMarkedDown.has(hostClusterId)
  ) {
    return;
  }
  hostMarkedDown.add(hostClusterId);
  void clusterNodesRepository
    .markAllNotReadyByHostCluster(hostClusterId)
    .then((n) =>
      console.info(
        "[cluster-node-status-informer] host unreachable, marked nodes notReady",
        { hostClusterId, count: n },
      ),
    )
    .catch((err: unknown) =>
      console.warn(
        "[cluster-node-status-informer] failed to bulk-mark notReady",
        { hostClusterId },
        errorMessage(err),
      ),
    );
}

async function handleEvent(
  hostClusterId: string,
  type: k8s.WatchEventType,
  node: k8s.V1Node,
): Promise<void> {
  const name = node.metadata?.name;
  if (!name) return;

  if (type === "DELETED") {
    // Match on hostname: install.sh sets --node-name=<slug>, join.sh sets
    // --node-name=$HOSTNAME (the tailscale name). Either way
    // cluster_node.hostname equals node.metadata.name.
    const row = await clusterNodesRepository.getByHostClusterHostname(
      hostClusterId,
      name,
    );
    if (!row) return;
    // Node was removed from K8s (operator drained + deleted). Don't soft-delete
    // the row - keep it visible so the operator notices and can clean up.
    await clusterNodesRepository.update(row.id, {
      joinState: CLUSTER_NODE_JOIN_STATE.notReady,
    });
    return;
  }

  await upsertNodeRow(hostClusterId, name, node);
}

// Shared by the watch and the pull path. Returns whether anything beyond the
// lastSeenAt heartbeat changed, so a reconcile can report what it really did.
async function upsertNodeRow(
  hostClusterId: string,
  name: string,
  node: k8s.V1Node,
): Promise<boolean> {
  const row = await clusterNodesRepository.getByHostClusterHostname(
    hostClusterId,
    name,
  );
  const now = new Date();
  if (row) return updateRowFromNode(row, node, now);

  // Self-heal: a node exists in K8s with no matching cluster_node row.
  // Likely the server's own row got lost, or the operator added a node
  // out-of-band.
  const publicIp = k8s.nodeExternalIp(node);
  const role = k8s.isControlPlaneNode(node)
    ? CLUSTER_NODE_ROLE.server
    : CLUSTER_NODE_ROLE.agent;
  const joinState = isReady(node)
    ? CLUSTER_NODE_JOIN_STATE.ready
    : CLUSTER_NODE_JOIN_STATE.notReady;
  try {
    await clusterNodesRepository.create({
      hostClusterId,
      role,
      hostname: name,
      k3sNodeName: name,
      publicIp,
      joinState,
      joinedAt: now,
      lastSeenAt: now,
    });
    if (publicIp) triggerAppDnsResync(hostClusterId);
    return true;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return false;
  }
}

async function updateRowFromNode(
  row: ClusterNodeRow,
  node: k8s.V1Node,
  now: Date,
): Promise<boolean> {
  const ready = isReady(node);
  const nextState = ready
    ? CLUSTER_NODE_JOIN_STATE.ready
    : CLUSTER_NODE_JOIN_STATE.notReady;
  const patch: Parameters<typeof clusterNodesRepository.update>[1] = {
    lastSeenAt: now,
  };
  if (row.joinState !== nextState) patch.joinState = nextState;
  if (row.k3sNodeName !== node.metadata?.name) {
    patch.k3sNodeName = node.metadata?.name ?? null;
  }
  // First time we see a healthy node, stamp joinedAt. We DON'T overwrite an
  // existing joinedAt - that's the original join moment, not "most recent
  // Ready=True".
  if (ready && !row.joinedAt) patch.joinedAt = now;
  const publicIp = k8s.nodeExternalIp(node);
  const ipChanged = publicIp !== row.publicIp;
  if (ipChanged) patch.publicIp = publicIp;
  await clusterNodesRepository.update(row.id, patch);
  // A node's public IP moved (or first appeared): reconcile the tenant app
  // wildcard to the cluster's live node IPs. Only on change, so routine
  // Ready-condition heartbeats don't hammer Cloudflare.
  if (ipChanged) triggerAppDnsResync(row.hostClusterId);
  return Object.keys(patch).some((field) => field !== "lastSeenAt");
}

// Best-effort, fire-and-forget: the node informer must never block or fail on
// a DNS reconcile. syncHostClusterAppDns is idempotent + advisory-locked.
function triggerAppDnsResync(hostClusterId: string): void {
  void hostClustersRepository
    .getById(hostClusterId)
    .then((row) => (row ? syncHostClusterAppDns(row) : undefined))
    .catch((err: unknown) =>
      console.warn(
        "[cluster-node-status-informer] app-dns resync failed",
        { hostClusterId },
        errorMessage(err),
      ),
    );
}

function isReady(node: k8s.V1Node): boolean {
  const conditions = node.status?.conditions ?? [];
  const ready = conditions.find((c) => c.type === "Ready");
  return ready?.status === "True";
}
