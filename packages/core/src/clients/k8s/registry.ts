// Per-host-cluster K8sClient cache. Callers must not retain references
// across invalidate(id) - the next get() returns a fresh client.

import type { K8sClient } from "./client";
import { createK8sClient, loadKubeconfigFromYaml } from "./client";
import { withExtraHeaders } from "./extra-headers";

const DEFAULT_TTL_MS = 60 * 60 * 1000;
const MAX_LOAD_ATTEMPTS = 3;

export type HostClusterKubeconfigSource = {
  yaml: string;
  // Cache key for the whole client. A caller that supplies extraHeaders must
  // fold them in, or a rotated credential keeps serving the old client until
  // the TTL expires.
  fingerprint: string;
  // Static headers every request to this cluster carries - the Access service
  // token pair for tunnel-reached clusters. Absent for direct/proxied reach.
  extraHeaders?: Readonly<Record<string, string>>;
};

export type HostClusterClientRegistry = {
  get(hostClusterId: string): Promise<K8sClient>;
  invalidate(hostClusterId: string): void;
  clear(): void;
};

export type CreateHostClusterClientRegistryInput = {
  loadKubeconfigForCluster: (
    hostClusterId: string,
  ) => Promise<HostClusterKubeconfigSource>;
  ttlMs?: number;
};

type CacheEntry = {
  client: K8sClient;
  expiresAt: number;
  fingerprint: string;
};

export function createHostClusterClientRegistry(
  input: CreateHostClusterClientRegistryInput,
): HostClusterClientRegistry {
  const ttlMs = input.ttlMs ?? DEFAULT_TTL_MS;
  const cache = new Map<string, CacheEntry>();
  const inflight = new Map<string, Promise<K8sClient>>();
  const generations = new Map<string, number>();

  function generation(id: string): number {
    return generations.get(id) ?? 0;
  }

  async function load(hostClusterId: string): Promise<K8sClient> {
    for (let attempt = 0; attempt < MAX_LOAD_ATTEMPTS; attempt++) {
      const startGen = generation(hostClusterId);
      const source = await input.loadKubeconfigForCluster(hostClusterId);
      // invalidate(id) ran during the load -> the source we just fetched
      // may pre-date the rotation. Retry rather than poison the cache.
      if (generation(hostClusterId) !== startGen) continue;
      const cached = cache.get(hostClusterId);
      if (cached && cached.fingerprint === source.fingerprint) {
        cached.expiresAt = Date.now() + ttlMs;
        return cached.client;
      }
      const kc = loadKubeconfigFromYaml(source.yaml);
      const client = createK8sClient(
        source.extraHeaders ? withExtraHeaders(kc, source.extraHeaders) : kc,
      );
      cache.set(hostClusterId, {
        client,
        expiresAt: Date.now() + ttlMs,
        fingerprint: source.fingerprint,
      });
      return client;
    }
    throw new Error(
      `host cluster ${hostClusterId} kubeconfig kept changing during load`,
    );
  }

  return {
    async get(hostClusterId) {
      const cached = cache.get(hostClusterId);
      if (cached && cached.expiresAt > Date.now()) return cached.client;

      const existing = inflight.get(hostClusterId);
      if (existing) return existing;

      const isRefresh = cached !== undefined;
      const promise = load(hostClusterId)
        .catch((err) => {
          // Refresh failure: drop the stale entry so we don't keep returning
          // an expired client on subsequent reads.
          if (isRefresh) cache.delete(hostClusterId);
          throw err;
        })
        .finally(() => {
          inflight.delete(hostClusterId);
        });
      inflight.set(hostClusterId, promise);
      return promise;
    },
    invalidate(hostClusterId) {
      generations.set(hostClusterId, generation(hostClusterId) + 1);
      cache.delete(hostClusterId);
      inflight.delete(hostClusterId);
    },
    clear() {
      // Bump every in-flight load's generation so it discards its result
      // instead of writing back to the cache we just emptied.
      for (const id of inflight.keys()) {
        generations.set(id, generation(id) + 1);
      }
      cache.clear();
      inflight.clear();
    },
  };
}
