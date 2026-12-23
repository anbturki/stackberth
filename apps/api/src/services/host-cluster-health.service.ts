import { errorMessage, NotFoundError } from "../lib/errors";
import {
  getHostClusterRegistry,
  type HostClusterK8sClient,
} from "../lib/host-cluster-registry";
import { APISERVER_TIMEOUT_MS, withTimeout } from "../lib/with-timeout";
import { hostClusterService } from "./host-cluster.service";
import {
  HEALTH_CHECK_NAMES,
  type HealthCheck,
  summarizeCilium,
  summarizeNodes,
} from "./host-cluster-health.summary";

export type {
  HealthCheck,
  HealthCheckStatus,
} from "./host-cluster-health.summary";

export type HostClusterLiveHealth = {
  checks: HealthCheck[];
  cachedAt: string;
};

// 15s lazy cache: per-pid Map fits single-replica console. Swap to Redis
// (port 3603 reserved) before multi-replica rollout.
const CACHE_TTL_MS = 15_000;

export { APISERVER_TIMEOUT_MS } from "../lib/with-timeout";

// Right after handback the apiserver path needs ~30-60s before the first
// listNode succeeds (operator proxy + MagicDNS, or the tunnel connector dialing
// out). Within this window an unreachable apiserver is "progressing", not
// "fail" - a fresh cluster reads as connecting instead of broken.
const WARMUP_WINDOW_MS = 5 * 60 * 1000;
const cache = new Map<
  string,
  { value: HostClusterLiveHealth; expiresAt: number }
>();

export const hostClusterHealthService = {
  async getLiveHealth(hostClusterId: string): Promise<HostClusterLiveHealth> {
    // 404 surfaces cleanly even on cold cache
    const cluster = await hostClusterService.getById(hostClusterId);

    const cached = cache.get(hostClusterId);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const checks = await runLiveChecks(
      hostClusterId,
      cluster.kubeconfigAttachedAt,
    );
    const value: HostClusterLiveHealth = {
      checks,
      cachedAt: new Date().toISOString(),
    };
    cache.set(hostClusterId, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
  },
};

// A fresh cluster (kubeconfig attached within the warm-up window) that can't be
// reached yet is still initializing, not broken - report warn, not fail.
function apiserverUnreachableCheck(
  detail: string,
  attachedAt: Date | null,
): HealthCheck {
  const warming =
    attachedAt != null && Date.now() - attachedAt.getTime() < WARMUP_WINDOW_MS;
  if (warming) {
    return {
      name: HEALTH_CHECK_NAMES.apiserver,
      status: "progressing",
      detail: "connecting - cluster is still coming up",
    };
  }
  return { name: HEALTH_CHECK_NAMES.apiserver, status: "fail", detail };
}

async function runLiveChecks(
  hostClusterId: string,
  attachedAt: Date | null,
): Promise<HealthCheck[]> {
  let client: HostClusterK8sClient;
  try {
    client = await getHostClusterRegistry().get(hostClusterId);
  } catch (err) {
    if (err instanceof NotFoundError) throw err;
    return [apiserverUnreachableCheck(errorMessage(err), attachedAt)];
  }

  const [nodesRes, ciliumRes] = await Promise.allSettled([
    withTimeout(client.core.listNode(), APISERVER_TIMEOUT_MS, "listNode"),
    withTimeout(
      client.core.listNamespacedPod({
        namespace: "kube-system",
        labelSelector: "k8s-app=cilium",
      }),
      APISERVER_TIMEOUT_MS,
      "listNamespacedPod",
    ),
  ]);

  if (nodesRes.status === "rejected") {
    return [
      apiserverUnreachableCheck(errorMessage(nodesRes.reason), attachedAt),
    ];
  }

  const nodes = nodesRes.value.items;
  const ciliumPods =
    ciliumRes.status === "fulfilled" ? ciliumRes.value.items : [];

  return [
    {
      name: HEALTH_CHECK_NAMES.apiserver,
      status: "ok",
      detail: `${nodes.length} node${nodes.length === 1 ? "" : "s"} listed`,
    },
    summarizeNodes(nodes),
    summarizeCilium(ciliumPods, ciliumRes.status === "rejected"),
  ];
}
