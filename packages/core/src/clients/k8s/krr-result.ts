// Typed shape of `krr simple -f json` output. KRR serializes a Pydantic
// `Result` model via `.json()`. Every field here is validated against
// robusta-dev/krr v1.28.0 (core/models/{result,objects,allocations,severity}.py).
// We narrow to what the capacity-automation allocate loop reads; unread
// sub-trees (config, per-error internals) stay as opaque records.

import { KRR_JSON_END, KRR_JSON_START } from "./krr-job";

export const KRR_SEVERITIES = [
  "UNKNOWN",
  "GOOD",
  "OK",
  "WARNING",
  "CRITICAL",
] as const;
export type KrrSeverity = (typeof KRR_SEVERITIES)[number];

export const KRR_RESOURCE_NAMES = ["cpu", "memory"] as const;
export type KrrResourceName = (typeof KRR_RESOURCE_NAMES)[number];

// KRR's KindLiteral (objects.py). Our services are Deployments; the rest are
// included for faithful parsing of a cluster-wide scan.
export const KRR_WORKLOAD_KINDS = [
  "Deployment",
  "DaemonSet",
  "StatefulSet",
  "Job",
  "CronJob",
  "Rollout",
  "DeploymentConfig",
  "StrimziPodSet",
  "GroupedJob",
] as const;
export type KrrWorkloadKind = (typeof KRR_WORKLOAD_KINDS)[number];

// A recommended/current value in KRR's native units: CPU in cores (0.015 =
// 15m), memory in bytes (262144000 = 250Mi). "?" means KRR could not compute
// it (insufficient Prometheus history); null means unset. The reconciler
// converts to k8s quantity strings; it must skip "?"/null rather than apply.
export type KrrRecommendationValue = number | "?" | null;

export type KrrRecommendation = {
  value: KrrRecommendationValue;
  severity: KrrSeverity;
};

// requests/limits values are always the {value,severity} object: KRR's
// ResourceScan.calculate wraps every entry in a Recommendation before emit,
// even though the model's type union also permits a bare value.
export type KrrResourceRecommendation = {
  requests: Partial<Record<KrrResourceName, KrrRecommendation>>;
  limits: Partial<Record<KrrResourceName, KrrRecommendation>>;
  info: Partial<Record<KrrResourceName, string | null>>;
};

export type KrrAllocations = {
  requests: Partial<Record<KrrResourceName, KrrRecommendationValue>>;
  limits: Partial<Record<KrrResourceName, KrrRecommendationValue>>;
  info: Partial<Record<KrrResourceName, string | null>>;
};

export type KrrObject = {
  // null when KRR runs in-cluster (no explicit cluster context).
  cluster: string | null;
  name: string;
  container: string;
  namespace: string;
  kind: KrrWorkloadKind;
  pods: Array<{ name: string; deleted: boolean }>;
  allocations: KrrAllocations;
  warnings: string[];
  labels: Record<string, string> | null;
  annotations: Record<string, string> | null;
};

export type KrrResourceScan = {
  object: KrrObject;
  recommended: KrrResourceRecommendation;
  severity: KrrSeverity;
};

export type KrrResult = {
  scans: KrrResourceScan[];
  score: number;
  resources: string[];
  description: string | null;
  strategy: { name: string; settings: Record<string, unknown> };
  errors: Array<Record<string, unknown>>;
  clusterSummary: Record<string, unknown>;
};

// Slice the JSON report out of the merged pod log stream. buildKrrJob brackets
// a `cat` of the clean --fileoutput file with the two sentinels, so the content
// between them is exactly the report (KRR's own forced stdout print sits before
// the START sentinel and is ignored). Returns null if the sentinels are absent
// (Job crashed before writing) or the payload is not valid JSON. Requires the
// logs to have been read WITHOUT timestamps, or the per-line prefix corrupts it.
export function parseKrrReport(logs: string): KrrResult | null {
  const start = logs.indexOf(KRR_JSON_START);
  if (start < 0) return null;
  const end = logs.indexOf(KRR_JSON_END, start + KRR_JSON_START.length);
  if (end < 0) return null;
  const payload = logs.slice(start + KRR_JSON_START.length, end).trim();
  if (!payload) return null;
  try {
    return JSON.parse(payload) as KrrResult;
  } catch {
    return null;
  }
}
