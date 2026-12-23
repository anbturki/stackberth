// Resilient K8s watch stream. Streams `?watch=true` line-delimited JSON
// directly via Bun's fetch with the kc-derived cert/key/ca on the `tls`
// option. We bypass @kubernetes/client-node's Watch class because it builds
// an https.Agent and passes it via fetch's `agent` option, which Bun silently
// drops (Bun issues #18157 / #19754) - the request goes out without the
// client cert and the apiserver returns 401.
//
// Long-lived push stream with resourceVersion-based resume so the consumer
// doesn't have to poll. Exponential backoff on disconnect.

import type {
  KubeConfig,
  KubernetesObject,
  V1Deployment,
  V1Node,
} from "@kubernetes/client-node";

export type WatchEventType = "ADDED" | "MODIFIED" | "DELETED" | "BOOKMARK";

const RECONNECT_BASE_MS = 1_000;
const RECONNECT_CAP_MS = 60_000;

export type WatchByGVKOptions = {
  // Full apiVersion as the API server expects it. "v1" for core,
  // "apps/v1" / "postgresql.cnpg.io/v1" for anything else.
  apiVersion: string;
  // Lowercase plural the API server serves the resource under
  // ("deployments", "clusters", "statefulsets"). CRD plurals don't
  // follow a derivable rule, so the caller passes it explicitly.
  plural: string;
  namespace?: string;
  labelSelector?: string;
};

type WatchEnvelope<T> = {
  type: WatchEventType | "ERROR";
  object: T;
};

type BunTlsInit = RequestInit & {
  tls?: { cert?: unknown; key?: unknown; ca?: unknown };
};

export function watchByGVK<T extends KubernetesObject>(
  config: KubeConfig,
  opts: WatchByGVKOptions,
  onEvent: (type: WatchEventType, obj: T) => void,
  onError?: (err: unknown) => void,
): () => void {
  let aborted = false;
  let controller: AbortController | null = null;
  let attempts = 0;
  let resourceVersion: string | undefined;
  let errorReported = false;

  const reportError = (err: unknown): void => {
    if (errorReported) return;
    errorReported = true;
    onError?.(err);
  };

  const scheduleReconnect = (): void => {
    attempts += 1;
    const delay = Math.min(
      RECONNECT_BASE_MS * 2 ** Math.min(attempts, 6),
      RECONNECT_CAP_MS,
    );
    setTimeout(() => {
      void start();
    }, delay);
  };

  const start = async (): Promise<void> => {
    if (aborted) return;
    controller = new AbortController();
    try {
      const url = buildWatchUrl(config, opts, resourceVersion);
      const init = await buildFetchInit(config, controller.signal);
      const resp = await fetch(url, init);
      // A resume cursor the apiserver has compacted past (etcd compaction, or
      // an apiserver restart while we were disconnected) comes back as 410
      // Gone. Resuming from it again loops 410 forever, so drop the cursor and
      // reconnect with a fresh list-watch. Reset attempts so the relist is
      // near-immediate, not stuck at the 60s backoff cap.
      if (resp.status === 410) {
        resourceVersion = undefined;
        attempts = 0;
        scheduleReconnect();
        return;
      }
      if (!resp.ok || !resp.body) {
        const text = await resp.text().catch(() => "");
        const err = new Error(
          `watch HTTP ${resp.status}: ${text || resp.statusText}`,
        );
        (err as { statusCode?: number }).statusCode = resp.status;
        throw err;
      }
      await consumeStream<T>(resp.body, (env) => {
        attempts = 0;
        errorReported = false;
        // Newer apiservers signal an expired cursor as an in-stream ERROR frame
        // (Status code 410) then close, rather than an HTTP 410. Drop the cursor
        // so the reconnect re-lists instead of re-resuming from the dead one.
        if (env.type === "ERROR") {
          if (isExpiredStatus(env.object)) resourceVersion = undefined;
          return;
        }
        const rv = env.object?.metadata?.resourceVersion;
        if (rv) resourceVersion = rv;
        if (env.type === "BOOKMARK") return;
        onEvent(env.type, env.object);
      });
      if (!aborted) scheduleReconnect();
    } catch (err) {
      if (aborted) return;
      reportError(err);
      scheduleReconnect();
    }
  };

  void start();

  return () => {
    aborted = true;
    controller?.abort();
  };
}

function buildWatchUrl(
  config: KubeConfig,
  opts: WatchByGVKOptions,
  resourceVersion?: string,
): string {
  const cluster = config.getCurrentCluster();
  if (!cluster) throw new Error("kubeconfig has no current cluster");
  const root =
    opts.apiVersion === "v1" ? "/api/v1" : `/apis/${opts.apiVersion}`;
  const ns = opts.namespace ? `/namespaces/${opts.namespace}` : "";
  const url = new URL(`${cluster.server}${root}${ns}/${opts.plural}`);
  url.searchParams.set("watch", "true");
  url.searchParams.set("allowWatchBookmarks", "true");
  if (resourceVersion) url.searchParams.set("resourceVersion", resourceVersion);
  if (opts.labelSelector)
    url.searchParams.set("labelSelector", opts.labelSelector);
  return url.toString();
}

async function buildFetchInit(
  config: KubeConfig,
  signal: AbortSignal,
): Promise<BunTlsInit> {
  // applyToFetchOptions emits auth headers (bearer/basic); applyToHTTPSOptions
  // only fills TLS material. Need both: headers from fetch, TLS from https.
  const fetchOpts: { headers?: Record<string, string> } = {};
  await (
    config as unknown as {
      applyToFetchOptions: (o: unknown) => Promise<void> | void;
    }
  ).applyToFetchOptions(fetchOpts);
  const httpsOpts: { cert?: unknown; key?: unknown; ca?: unknown } = {};
  await (
    config as unknown as {
      applyToHTTPSOptions: (o: unknown) => Promise<void> | void;
    }
  ).applyToHTTPSOptions(httpsOpts);
  return {
    method: "GET",
    signal,
    headers: fetchOpts.headers,
    tls: {
      cert: httpsOpts.cert,
      key: httpsOpts.key,
      ca: httpsOpts.ca,
    },
  };
}

async function consumeStream<T extends KubernetesObject>(
  body: ReadableStream<Uint8Array>,
  onEnvelope: (env: WatchEnvelope<T>) => void,
): Promise<void> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newlineIndex = buffer.indexOf("\n");
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (line) {
        const env = JSON.parse(line) as WatchEnvelope<T>;
        onEnvelope(env);
      }
      newlineIndex = buffer.indexOf("\n");
    }
  }
}

// An ERROR watch frame carries a v1.Status; code 410 / reason "Expired" mean
// the resume cursor is compacted past and the watch must re-list.
function isExpiredStatus(obj: unknown): boolean {
  const status = obj as { code?: number; reason?: string } | null;
  if (!status) return false;
  return status.code === 410 || status.reason === "Expired";
}

export function watchDeployments(
  config: KubeConfig,
  onEvent: (type: WatchEventType, deployment: V1Deployment) => void,
  onError?: (err: unknown) => void,
): () => void {
  return watchByGVK<V1Deployment>(
    config,
    { apiVersion: "apps/v1", plural: "deployments" },
    onEvent,
    onError,
  );
}

export function watchNodes(
  config: KubeConfig,
  onEvent: (type: WatchEventType, node: V1Node) => void,
  onError?: (err: unknown) => void,
): () => void {
  return watchByGVK<V1Node>(
    config,
    { apiVersion: "v1", plural: "nodes" },
    onEvent,
    onError,
  );
}
