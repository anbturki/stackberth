import type { K8sClient } from "./client";

export type PodContainerUsage = {
  name: string;
  // k8s resource quantity strings as metrics-server reports them, e.g. cpu
  // "15m" (millicores) / memory "64Mi". Left unparsed so no conversion is
  // fabricated; the caller/agent reads the quantity directly.
  cpu: string;
  memory: string;
};

export type PodUsage = {
  podName: string;
  containers: PodContainerUsage[];
};

// metrics.k8s.io PodMetrics list shape (metrics-server). The custom-objects API
// returns it untyped, so narrow to the fields we read.
type PodMetricsList = {
  items: Array<{
    metadata?: { name?: string };
    containers?: Array<{
      name?: string;
      usage?: { cpu?: string; memory?: string };
    }>;
  }>;
};

// Read live pod CPU/memory from metrics.k8s.io through the custom-objects API
// (which carries the Bun HTTP fix, unlike the SDK's own Metrics helper).
// labelSelector narrows to one workload's pods. Throws if the metrics API is
// absent (metrics-server not installed) - the caller decides what that means.
export async function readPodMetrics(
  client: K8sClient,
  namespace: string,
  opts: { labelSelector?: string } = {},
): Promise<PodUsage[]> {
  const res = (await client.customObjects.listNamespacedCustomObject({
    group: "metrics.k8s.io",
    version: "v1beta1",
    namespace,
    plural: "pods",
    labelSelector: opts.labelSelector,
  })) as PodMetricsList;
  return (res.items ?? []).map((item) => ({
    podName: item.metadata?.name ?? "",
    containers: (item.containers ?? []).map((c) => ({
      name: c.name ?? "",
      cpu: c.usage?.cpu ?? "",
      memory: c.usage?.memory ?? "",
    })),
  }));
}
