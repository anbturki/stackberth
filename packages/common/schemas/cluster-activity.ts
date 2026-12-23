import { z } from "zod";

export const ACTIVITY_SOURCE = {
  K8S: "k8s",
  ARGO: "argo",
  LONGHORN: "longhorn",
  POD: "pod",
} as const;

export const POD_LOG_SCOPE = {
  OFF: "off",
  FAILING: "failing",
  ALL: "all",
} as const;

export type PodLogScope = (typeof POD_LOG_SCOPE)[keyof typeof POD_LOG_SCOPE];

export const ACTIVITY_LEVEL = {
  INFO: "info",
  WARN: "warn",
  ERROR: "error",
} as const;

export const clusterActivityEntrySchema = z.object({
  id: z.string(),
  ts: z.string(),
  source: z.enum(Object.values(ACTIVITY_SOURCE) as [string, ...string[]]),
  level: z.enum(Object.values(ACTIVITY_LEVEL) as [string, ...string[]]),
  object: z.string(),
  reason: z.string().nullable(),
  message: z.string(),
});

export type ClusterActivityEntry = z.infer<typeof clusterActivityEntrySchema>;

export const clusterActivityFeedSchema = z.object({
  entries: z.array(clusterActivityEntrySchema),
});

export type ClusterActivityFeed = z.infer<typeof clusterActivityFeedSchema>;
