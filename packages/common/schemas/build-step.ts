import { z } from "zod";
import { BUILD_JOB_STATUS, type BuildJobStatus } from "./build-job";
import { DEPLOY_STATUS } from "./service-deploy";
import { SOURCE_KIND, type SourceKind } from "./source";

export const BUILD_STEP_STATUS = {
  QUEUED: "queued",
  RUNNING: "running",
  SUCCEEDED: "succeeded",
  FAILED: "failed",
  SKIPPED: "skipped",
} as const;
export const buildStepStatusSchema = z.enum(
  Object.values(BUILD_STEP_STATUS) as [string, ...string[]],
);
export type BuildStepStatus =
  (typeof BUILD_STEP_STATUS)[keyof typeof BUILD_STEP_STATUS];

export const CLONE_STEP_ORDINAL = 1;

// The first pipeline step fetches the source tree; its label depends on where
// the source comes from (a git clone vs an uploaded archive). The seeded name
// is the git default; the display label is re-derived per build in
// buildStepDisplayName so the stored step key stays stable.
export const SOURCE_STEP_LABELS = {
  [SOURCE_KIND.GIT]: "Clone",
  [SOURCE_KIND.UPLOAD]: "Fetch source",
} as const satisfies Record<SourceKind, string>;

// representsStatus=null steps are driven manually (not by build_job transitions).
// Names are user-facing - no k8s vocabulary.
export const BUILD_STEPS: ReadonlyArray<{
  ordinal: number;
  name: string;
  representsStatus: BuildJobStatus | null;
}> = [
  {
    ordinal: 0,
    name: "Queued",
    representsStatus: BUILD_JOB_STATUS.QUEUED,
  },
  {
    ordinal: CLONE_STEP_ORDINAL,
    name: SOURCE_STEP_LABELS[SOURCE_KIND.GIT],
    representsStatus: BUILD_JOB_STATUS.CLONING,
  },
  {
    ordinal: 2,
    name: "Build",
    representsStatus: BUILD_JOB_STATUS.BUILDING,
  },
  {
    ordinal: 3,
    name: "Push",
    representsStatus: BUILD_JOB_STATUS.PUSHING,
  },
  { ordinal: 4, name: "Deploy", representsStatus: null },
  { ordinal: 5, name: "Run", representsStatus: null },
  { ordinal: 6, name: "Endpoint", representsStatus: null },
];

export const DEPLOY_STEP_ORDINAL = 4;
export const RUN_STEP_ORDINAL = 5;
export const ENDPOINT_STEP_ORDINAL = 6;

// User-facing label for a step, varied by source kind at the render layer.
// Only the source step differs; every other step uses its seeded name.
export function buildStepDisplayName(
  step: { ordinal: number; name: string },
  sourceKind: SourceKind,
): string {
  if (step.ordinal === CLONE_STEP_ORDINAL)
    return SOURCE_STEP_LABELS[sourceKind];
  return step.name;
}

export const PIPELINE_STATUS = {
  FAILED: "failed",
  RUNNING: "running",
  SUCCEEDED: "succeeded",
  SKIPPED: "skipped",
} as const;
export type PipelineStatus =
  (typeof PIPELINE_STATUS)[keyof typeof PIPELINE_STATUS];

export function rollupPipelineStatus(
  buildJobStatus: string,
  steps: ReadonlyArray<{ status: string }>,
): PipelineStatus {
  if (
    buildJobStatus === BUILD_JOB_STATUS.FAILED ||
    buildJobStatus === BUILD_JOB_STATUS.CANCELLED ||
    buildJobStatus === DEPLOY_STATUS.SUPERSEDED
  ) {
    return PIPELINE_STATUS.FAILED;
  }
  for (const s of steps) {
    if (s.status === BUILD_STEP_STATUS.FAILED) return PIPELINE_STATUS.FAILED;
  }
  for (const s of steps) {
    if (
      s.status === BUILD_STEP_STATUS.RUNNING ||
      s.status === BUILD_STEP_STATUS.QUEUED
    )
      return PIPELINE_STATUS.RUNNING;
  }
  if (
    buildJobStatus === BUILD_JOB_STATUS.QUEUED ||
    buildJobStatus === BUILD_JOB_STATUS.CLONING ||
    buildJobStatus === BUILD_JOB_STATUS.BUILDING ||
    buildJobStatus === BUILD_JOB_STATUS.PUSHING
  ) {
    return PIPELINE_STATUS.RUNNING;
  }
  return PIPELINE_STATUS.SUCCEEDED;
}

export const buildStepSchema = z.object({
  id: z.string(),
  buildJobId: z.string(),
  ordinal: z.number().int().min(0),
  name: z.string(),
  status: buildStepStatusSchema,
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  statusMessage: z.string().nullable(),
  logBytes: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type BuildStep = z.infer<typeof buildStepSchema>;
