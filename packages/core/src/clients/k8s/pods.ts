import { PassThrough } from "node:stream";
import { Log, type V1Pod } from "@kubernetes/client-node";
import type { K8sClient } from "./client";

export async function listNamespacedPods(
  client: K8sClient,
  namespace: string,
  opts: { labelSelector?: string } = {},
): Promise<V1Pod[]> {
  const res = await client.core.listNamespacedPod({
    namespace,
    labelSelector: opts.labelSelector,
  });
  return res.items;
}

// Delete one pod. The owning Deployment/ReplicaSet recreates it, so this is the
// primitive behind a rolling restart (delete pods, controller re-spawns).
export async function deleteNamespacedPod(
  client: K8sClient,
  namespace: string,
  name: string,
): Promise<void> {
  await client.core.deleteNamespacedPod({ name, namespace });
}

// Recent events for a single Pod, oldest first. Used to surface
// scheduling / image-pull / oom failures on the service detail page.
export async function listPodEvents(
  client: K8sClient,
  namespace: string,
  podName: string,
  opts: { limit?: number } = {},
): Promise<
  Array<{
    type: string;
    reason: string;
    message: string;
    count: number;
    firstTimestamp: string | null;
    lastTimestamp: string | null;
  }>
> {
  const res = await client.core.listNamespacedEvent({
    namespace,
    fieldSelector: `involvedObject.name=${podName}`,
  });
  const sorted = res.items.slice().sort((a, b) => {
    const at = a.lastTimestamp ?? a.eventTime ?? a.metadata?.creationTimestamp;
    const bt = b.lastTimestamp ?? b.eventTime ?? b.metadata?.creationTimestamp;
    return new Date(at ?? 0).getTime() - new Date(bt ?? 0).getTime();
  });
  const limit = opts.limit ?? 20;
  return sorted.slice(-limit).map((e) => ({
    type: e.type ?? "",
    reason: e.reason ?? "",
    message: e.message ?? "",
    count: e.count ?? 1,
    firstTimestamp:
      e.firstTimestamp instanceof Date
        ? e.firstTimestamp.toISOString()
        : (e.firstTimestamp ?? null),
    lastTimestamp:
      e.lastTimestamp instanceof Date
        ? e.lastTimestamp.toISOString()
        : (e.lastTimestamp ?? null),
  }));
}

export type PodLogTailOptions = {
  sinceSeconds?: number;
  tailLines?: number;
  // Read the last terminated container's logs instead of the running one -
  // the only way to recover a crashed container's stdout under CrashLoopBackOff.
  previous?: boolean;
  // Prefix each line with an RFC3339 timestamp (default true). Turn OFF when the
  // logs carry machine output that must round-trip verbatim (e.g. a multi-line
  // JSON blob cat'd to stdout) - the per-line prefix would corrupt it.
  timestamps?: boolean;
};

// Returns the buffered log tail with RFC3339 timestamps prefixed on each line
// (the caller parses the prefix into the entry ts) unless timestamps is false.
export async function readPodLogTail(
  client: K8sClient,
  namespace: string,
  name: string,
  container: string,
  opts: PodLogTailOptions = {},
): Promise<string> {
  return client.core.readNamespacedPodLog({
    name,
    namespace,
    container,
    timestamps: opts.timestamps ?? true,
    sinceSeconds: opts.sinceSeconds,
    tailLines: opts.tailLines,
    previous: opts.previous,
  });
}

// Stream Pod logs line-by-line. `onLine` is called once per newline-
// delimited line as the underlying SPDY connection feeds data; the
// caller gets an abort function to stop streaming on disconnect.
//
// Built on the K8s `Log` class (which speaks the apiserver's log
// streaming protocol) rather than `readNamespacedPodLog` which buffers.
// Streams off the same kubeconfig the rest of the client uses (client.kc),
// so it targets the caller's per-tenant host cluster.
export async function streamPodLogs(
  client: K8sClient,
  namespace: string,
  podName: string,
  container: string,
  onLine: (line: string) => void,
  opts: { sinceSeconds?: number; tailLines?: number } = {},
): Promise<() => void> {
  const log = new Log(client.kc);
  const passthrough = new PassThrough();
  let buffer = "";
  passthrough.on("data", (chunk: Buffer | string) => {
    buffer += chunk.toString();
    let idx = buffer.indexOf("\n");
    while (idx !== -1) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (line) onLine(line);
      idx = buffer.indexOf("\n");
    }
  });
  const abort = await log.log(namespace, podName, container, passthrough, {
    follow: true,
    timestamps: true,
    sinceSeconds: opts.sinceSeconds,
    tailLines: opts.tailLines,
    pretty: false,
    previous: false,
  });
  return () => {
    try {
      abort.abort();
    } catch {
      /* already aborted */
    }
    passthrough.destroy();
  };
}
