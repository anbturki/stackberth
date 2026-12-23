import { z } from "zod";
import { orgIdSchema } from "./identity";
import { commitShaSchema, deployTriggerSchema } from "./service";
import { sourceKindSchema } from "./source";

// Lifecycle states for an in-cluster BuildKit job. queued -> cloning ->
// building -> pushing are non-terminal; succeeded / failed / cancelled
// are terminal. Order is informational (status watcher publishes
// transitions to NOTIFY channels), not enforced at the DB layer.
export const BUILD_JOB_STATUS = {
  QUEUED: "queued",
  CLONING: "cloning",
  BUILDING: "building",
  PUSHING: "pushing",
  SUCCEEDED: "succeeded",
  FAILED: "failed",
  CANCELLED: "cancelled",
} as const;
export const buildJobStatusSchema = z.enum(
  Object.values(BUILD_JOB_STATUS) as [string, ...string[]],
);
export type BuildJobStatus =
  (typeof BUILD_JOB_STATUS)[keyof typeof BUILD_JOB_STATUS];

export const TERMINAL_BUILD_JOB_STATUSES: ReadonlyArray<BuildJobStatus> = [
  BUILD_JOB_STATUS.SUCCEEDED,
  BUILD_JOB_STATUS.FAILED,
  BUILD_JOB_STATUS.CANCELLED,
];

export const IN_FLIGHT_BUILD_JOB_STATUSES: ReadonlyArray<BuildJobStatus> = [
  BUILD_JOB_STATUS.CLONING,
  BUILD_JOB_STATUS.BUILDING,
  BUILD_JOB_STATUS.PUSHING,
];

// A build that succeeded but whose deploy emission failed carries this prefix
// on its statusMessage. Set by the orchestrator, matched by the runtime rollup
// to surface the "build-blocked" state - keep the two in sync via this const.
export const BUILD_DEPLOY_EMISSION_FAILED_PREFIX =
  "Build OK; deploy emission failed";

// Wire shape returned by /api endpoints. Dates serialize as ISO strings
// at the boundary (zod 4 toJSONSchema rejects Date).
export const buildJobSchema = z.object({
  id: z.string(),
  organizationId: orgIdSchema,
  serviceId: z.string(),
  environmentId: z.string(),
  serviceDeployId: z.string().nullable(),

  sourceKind: sourceKindSchema,
  // Null for upload-source builds (no git commit/branch).
  commitSha: z.string().nullable(),
  commitMessage: z.string().nullable(),
  commitAuthorLogin: z.string().nullable(),
  branch: z.string().nullable(),

  dockerfilePath: z.string(),
  buildContext: z.string(),
  buildArgs: z.record(z.string(), z.string()).nullable(),

  status: buildJobStatusSchema,
  statusMessage: z.string().nullable(),
  triggeredBy: deployTriggerSchema,

  imageRef: z.string().nullable(),

  k8sJobName: z.string().nullable(),
  k8sNamespace: z.string().nullable(),

  queuedAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  // Derived: rolls up build_job.status with all step statuses so the
  // UI shows true end-to-end deploy outcome, not just the build phase.
  // Optional because list endpoints don't always compute it.
  pipelineStatus: z
    .enum(["failed", "running", "succeeded", "skipped"])
    .optional(),
});
export type BuildJob = z.infer<typeof buildJobSchema>;

// POST /api/services/:id/deploy body once route is rewired.
// Mirrors deployServiceInputSchema in shape so the rewire is a swap not
// a contract break.
export const enqueueBuildInputSchema = z.object({
  commitSha: commitShaSchema.optional(),
  commitMessage: z.string().max(200).optional(),
  commitAuthorLogin: z.string().max(40).optional(),
  triggeredBy: deployTriggerSchema.optional(),
});
export type EnqueueBuildInput = z.infer<typeof enqueueBuildInputSchema>;
