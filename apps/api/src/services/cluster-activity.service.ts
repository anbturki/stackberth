import {
  type ClusterActivityEntry,
  type ClusterActivityFeed,
  type OrgId,
  POD_LOG_SCOPE,
  type PodLogScope,
} from "@aliturki/stackberth-common/schemas";
import { argocd, k8s, longhorn } from "@aliturki/stackberth-core/clients";
import { clustersRepository } from "@aliturki/stackberth-db";
import { EventHub } from "../lib/event-hub";
import { getHostClient } from "../lib/host-client";
import { isVerifyTimeout, raceVerifyTimeout } from "../lib/host-verify-timeout";

const REFRESH_INTERVAL_MS = 5_000;
const MAX_ENTRIES = 50;
const LOG_SINCE_SECONDS = 30;
const LOG_TAIL_LINES = 20;
const LOG_MAX_LINES_PER_POD_PER_TICK = 5;
const LOG_MAX_PODS_PER_TICK = 5;

const refreshTimers = new Map<string, ReturnType<typeof setInterval>>();

export const clusterActivityEvents = new EventHub<ClusterActivityFeed>({
  onFirstSubscribe: (key) => startRefresh(key),
  onLastUnsubscribe: (key) => stopRefresh(key),
});

export function activityStreamKey(
  orgId: OrgId,
  id: string,
  scope: PodLogScope,
): string {
  return `${orgId}:${id}:${scope}`;
}

function parseKey(
  key: string,
): { orgId: OrgId; id: string; scope: PodLogScope } | null {
  const parts = key.split(":");
  if (parts.length < 3) return null;
  const [orgId, id, scope] = parts;
  if (!orgId || !id || !scope) return null;
  if (!isPodLogScope(scope)) return null;
  return { orgId: orgId as OrgId, id, scope };
}

function isPodLogScope(value: string): value is PodLogScope {
  return (Object.values(POD_LOG_SCOPE) as string[]).includes(value);
}

function startRefresh(key: string): void {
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
    const feed = await buildFeed(parsed.orgId, parsed.id, parsed.scope);
    if (feed) clusterActivityEvents.publish(key, feed);
  } catch (err) {
    console.error("[cluster-activity] tick failed", key, err);
  }
}

export async function buildFeed(
  orgId: OrgId,
  id: string,
  scope: PodLogScope = POD_LOG_SCOPE.FAILING,
): Promise<ClusterActivityFeed | null> {
  const row = await clustersRepository.getById(id, orgId);
  if (!row) return null;
  const client = getHostClient();
  const [events, app, volumes, pods] = await Promise.all([
    safeListEvents(client, row.hostNamespace),
    safeGetApp(client, row.vclusterName),
    safeListLonghornVolumes(client, row.hostNamespace),
    scope === POD_LOG_SCOPE.OFF
      ? Promise.resolve([])
      : safeListPods(client, row.hostNamespace),
  ]);
  const logEntries =
    scope === POD_LOG_SCOPE.OFF
      ? []
      : await collectPodLogEntries(client, row.hostNamespace, pods, scope);
  const entries = [
    ...events.flatMap(eventToEntry),
    ...appToEntries(row.vclusterName, app),
    ...volumes.flatMap(volumeToEntries),
    ...logEntries,
  ]
    .sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))
    .slice(0, MAX_ENTRIES);
  return { entries };
}

async function safeListEvents(client: k8s.K8sClient, ns: string) {
  try {
    const r = await raceVerifyTimeout(k8s.listNamespacedEvents(client, ns));
    if (isVerifyTimeout(r)) return [];
    return r;
  } catch (err) {
    console.error("[cluster-activity] listNamespacedEvents failed", ns, err);
    return [];
  }
}

async function safeGetApp(client: k8s.K8sClient, name: string) {
  try {
    const r = await raceVerifyTimeout(argocd.getApplication(client, name));
    if (isVerifyTimeout(r)) return null;
    return r;
  } catch (err) {
    console.error("[cluster-activity] getApplication failed", name, err);
    return null;
  }
}

async function safeListLonghornVolumes(client: k8s.K8sClient, ns: string) {
  try {
    const r = await raceVerifyTimeout(
      longhorn.listVolumesByNamespace(client, ns),
    );
    if (isVerifyTimeout(r)) return [];
    return r;
  } catch (err) {
    console.error("[cluster-activity] listVolumesByNamespace failed", ns, err);
    return [];
  }
}

async function safeListPods(client: k8s.K8sClient, ns: string) {
  try {
    const r = await raceVerifyTimeout(k8s.listNamespacedPods(client, ns));
    if (isVerifyTimeout(r)) return [];
    return r;
  } catch (err) {
    console.error("[cluster-activity] listNamespacedPods failed", ns, err);
    return [];
  }
}

function eventToEntry(
  e: Awaited<ReturnType<typeof k8s.listNamespacedEvents>>[number],
): ClusterActivityEntry[] {
  const ts =
    e.lastTimestamp?.toString() ??
    e.eventTime?.toString() ??
    e.metadata?.creationTimestamp?.toString() ??
    new Date().toISOString();
  const involved = e.involvedObject;
  const kind = involved?.kind?.toLowerCase() ?? "object";
  const name = involved?.name ?? "?";
  return [
    {
      id: e.metadata?.uid ?? `${kind}/${name}/${ts}/${e.reason ?? ""}`,
      ts,
      source: "k8s",
      level: e.type === "Warning" ? "warn" : "info",
      object: `${kind}/${name}`,
      reason: e.reason ?? null,
      message: e.message ?? "",
    },
  ];
}

function inferArgoLevel(
  sync: string | undefined,
  health: string | undefined,
): ClusterActivityEntry["level"] {
  if (health === "Degraded") return "error";
  if (sync === "OutOfSync" || health === "Progressing") return "warn";
  return "info";
}

function appToEntries(
  appName: string,
  app: Awaited<ReturnType<typeof argocd.getApplication>>,
): ClusterActivityEntry[] {
  if (!app?.status) return [];
  const out: ClusterActivityEntry[] = [];
  const objectRef = `app/${appName}`;
  const sync = app.status.sync?.status;
  const health = app.status.health?.status;
  const opState = app.status.operationState;
  const baseTs = new Date().toISOString();

  if (sync || health) {
    out.push({
      id: `argo:${appName}:sync:${sync ?? "?"}:health:${health ?? "?"}`,
      ts: baseTs,
      source: "argo",
      level: inferArgoLevel(sync, health),
      object: objectRef,
      reason: `${sync ?? "?"} / ${health ?? "?"}`,
      message: app.status.health?.message ?? `sync=${sync} health=${health}`,
    });
  }
  if (opState?.message) {
    out.push({
      id: `argo:${appName}:op:${opState.startedAt ?? baseTs}`,
      ts: opState.finishedAt ?? opState.startedAt ?? baseTs,
      source: "argo",
      level:
        opState.phase === "Failed" || opState.phase === "Error"
          ? "error"
          : "info",
      object: objectRef,
      reason: opState.phase ?? null,
      message: opState.message,
    });
  }
  for (const c of app.status.conditions ?? []) {
    out.push({
      id: `argo:${appName}:cond:${c.type}:${c.lastTransitionTime ?? baseTs}`,
      ts: c.lastTransitionTime ?? baseTs,
      source: "argo",
      level: c.type.toLowerCase().includes("error") ? "error" : "warn",
      object: objectRef,
      reason: c.type,
      message: c.message,
    });
  }
  return out;
}

function volumeToEntries(
  v: Awaited<ReturnType<typeof longhorn.listVolumesByNamespace>>[number],
): ClusterActivityEntry[] {
  const out: ClusterActivityEntry[] = [];
  const name = v.metadata?.name ?? "?";
  const objectRef = `volume/${name}`;
  const baseTs = new Date().toISOString();
  const robustness = v.status?.robustness;
  const state = v.status?.state;
  if (robustness && robustness !== "healthy") {
    out.push({
      id: `longhorn:${name}:robustness:${robustness}`,
      ts: baseTs,
      source: "longhorn",
      level: robustness === "faulted" ? "error" : "warn",
      object: objectRef,
      reason: `robustness=${robustness}`,
      message: `volume ${name} robustness is ${robustness} (state=${state ?? "?"})`,
    });
  }
  for (const c of v.status?.conditions ?? []) {
    if (!c.type || c.status === "True" || c.status === undefined) continue;
    out.push({
      id: `longhorn:${name}:cond:${c.type}:${c.lastTransitionTime ?? baseTs}`,
      ts: c.lastTransitionTime ?? baseTs,
      source: "longhorn",
      level: c.type.toLowerCase().includes("fault") ? "error" : "warn",
      object: objectRef,
      reason: c.type,
      message: c.message ?? c.reason ?? `${c.type}=${c.status}`,
    });
  }
  return out;
}

type PodLike = Awaited<ReturnType<typeof k8s.listNamespacedPods>>[number];

function pickPodsForLogs(pods: PodLike[], scope: PodLogScope): PodLike[] {
  if (scope === POD_LOG_SCOPE.OFF) return [];
  if (scope === POD_LOG_SCOPE.ALL) return pods.slice(0, LOG_MAX_PODS_PER_TICK);
  return pods
    .filter((p) => {
      const phase = p.status?.phase;
      if (phase === "Pending" || phase === "Failed") return true;
      const containers = p.status?.containerStatuses ?? [];
      return containers.some(
        (c) =>
          c.restartCount > 0 ||
          c.state?.waiting !== undefined ||
          c.state?.terminated !== undefined,
      );
    })
    .slice(0, LOG_MAX_PODS_PER_TICK);
}

async function collectPodLogEntries(
  client: k8s.K8sClient,
  ns: string,
  pods: PodLike[],
  scope: PodLogScope,
): Promise<ClusterActivityEntry[]> {
  const picks = pickPodsForLogs(pods, scope);
  const results = await Promise.all(
    picks.flatMap((pod) => {
      const name = pod.metadata?.name;
      if (!name) return [];
      const containers = pod.spec?.containers ?? [];
      return containers.map(async (c) => {
        try {
          const r = await raceVerifyTimeout(
            k8s.readPodLogTail(client, ns, name, c.name, {
              sinceSeconds: LOG_SINCE_SECONDS,
              tailLines: LOG_TAIL_LINES,
            }),
          );
          if (isVerifyTimeout(r)) return [];
          return logTextToEntries(name, c.name, r);
        } catch (err) {
          console.error(
            "[cluster-activity] readPodLogTail failed",
            ns,
            name,
            c.name,
            err,
          );
          return [];
        }
      });
    }),
  );
  return results.flat();
}

function logTextToEntries(
  podName: string,
  container: string,
  text: string,
): ClusterActivityEntry[] {
  if (!text) return [];
  const lines = text.split("\n").filter((l) => l.length > 0);
  const tail = lines.slice(-LOG_MAX_LINES_PER_POD_PER_TICK);
  const objectRef = `pod/${podName}/${container}`;
  const out: ClusterActivityEntry[] = [];
  for (const line of tail) {
    const spaceIdx = line.indexOf(" ");
    let ts = new Date().toISOString();
    let message = line;
    if (spaceIdx > 0) {
      const maybeTs = line.slice(0, spaceIdx);
      if (!Number.isNaN(Date.parse(maybeTs))) {
        ts = maybeTs;
        message = line.slice(spaceIdx + 1);
      }
    }
    out.push({
      id: `pod:${podName}:${container}:${ts}:${hashLine(message)}`,
      ts,
      source: "pod",
      level: "info",
      object: objectRef,
      reason: container,
      message,
    });
  }
  return out;
}

// DJB2: same id across ticks so React doesn't re-blink identical lines.
function hashLine(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}
