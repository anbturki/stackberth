// Real-time cluster status fan-out. Owns the EventHub + the per-cluster
// refresh loop that runs only while there is at least one open SSE
// subscriber for that cluster.
//
// Composite key `${orgId}:${clusterId}` so a subscriber in org A can
// never receive events for org B (defense in depth on top of the route
// auth check).

import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { createCluster } from "@aliturki/stackberth-core/intent";
import type {
  ClusterRow,
  UpdateClusterStatusInput,
} from "@aliturki/stackberth-db";
import { clustersRepository } from "@aliturki/stackberth-db";
import { verifyToPatch } from "../lib/cluster-status";
import { EventHub } from "../lib/event-hub";
import { getHostClient } from "../lib/host-client";
import { serializeCluster } from "../lib/serialize";

export type ClusterEvent = ReturnType<typeof serializeCluster>;

const REFRESH_INTERVAL_MS = 3_000;

const refreshTimers = new Map<string, ReturnType<typeof setInterval>>();

export const clusterEvents = new EventHub<ClusterEvent>({
  onFirstSubscribe: (key) => startRefresh(key),
  onLastUnsubscribe: (key) => stopRefresh(key),
});

function parseKey(key: string): { orgId: OrgId; id: string } | null {
  const idx = key.indexOf(":");
  if (idx < 0) return null;
  return { orgId: key.slice(0, idx) as OrgId, id: key.slice(idx + 1) };
}

export function streamKey(orgId: OrgId, id: string): string {
  return `${orgId}:${id}`;
}

function startRefresh(key: string): void {
  // Kick once immediately so the first subscriber gets a fresh snapshot,
  // then run on interval until the last subscriber disconnects.
  void tick(key);
  const timer = setInterval(() => void tick(key), REFRESH_INTERVAL_MS);
  refreshTimers.set(key, timer);
}

function stopRefresh(key: string): void {
  const timer = refreshTimers.get(key);
  if (timer) clearInterval(timer);
  refreshTimers.delete(key);
}

async function tick(key: string): Promise<void> {
  const parsed = parseKey(key);
  if (!parsed) return;
  try {
    await refreshAndPublish(parsed.orgId, parsed.id);
  } catch {
    // Background refresh errors are non-fatal; the next tick retries.
  }
}

async function refreshAndPublish(
  orgId: OrgId,
  id: string,
): Promise<ClusterRow | null> {
  const row = await clustersRepository.getById(id, orgId);
  if (!row) return null;

  const verify = await createCluster.verifyCreateCluster(getHostClient(), {
    vclusterName: row.vclusterName,
  });
  return await updateClusterStatusAndPublish(
    orgId,
    id,
    verifyToPatch(verify, row),
  );
}

// One choke point for status mutations: every code path that writes a
// cluster status MUST go through here so subscribers see the change.
// Skip publish on empty patch - the refresh tick hits this every 3s once
// the cluster is in steady state, and re-emitting the same row would
// re-render every connected tab for no reason.
export async function updateClusterStatusAndPublish(
  orgId: OrgId,
  id: string,
  patch: UpdateClusterStatusInput,
): Promise<ClusterRow | null> {
  const updated = await clustersRepository.updateStatus(id, orgId, patch);
  if (updated && Object.keys(patch).length > 0) {
    clusterEvents.publish(streamKey(orgId, id), serializeCluster(updated));
  }
  return updated;
}
