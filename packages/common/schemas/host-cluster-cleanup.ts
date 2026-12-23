import { z } from "zod";

export const CLEANUP_STEP_STATUSES = ["ok", "skipped", "failed"] as const;
export type CleanupStepStatus = (typeof CLEANUP_STEP_STATUSES)[number];

export const CLEANUP_STEP_KEYS = [
  "tailnetDevices",
  "operatorDevice",
  "perClusterOAuthClient",
  "operatorOAuthClient",
  "tagPolicy",
  "tunnel",
  "apiserverAccess",
  "appDns",
  "nodeRows",
  "hostRecord",
] as const;
export type CleanupStepKey = (typeof CLEANUP_STEP_KEYS)[number];

export const cleanupStepResultSchema = z.object({
  key: z.enum(CLEANUP_STEP_KEYS),
  status: z.enum(CLEANUP_STEP_STATUSES),
  detail: z.string().nullable(),
});
export type CleanupStepResult = z.infer<typeof cleanupStepResultSchema>;

export const hostClusterDeleteReportSchema = z.object({
  ok: z.literal(true),
  cleanup: z.array(cleanupStepResultSchema),
});
export type HostClusterDeleteReport = z.infer<
  typeof hostClusterDeleteReportSchema
>;
