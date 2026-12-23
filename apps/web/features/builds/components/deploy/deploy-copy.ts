import {
  BUILD_STEP_STATUS,
  type BuildStep,
  PIPELINE_STATUS,
  type PipelineStatus,
} from "@aliturki/stackberth-common/schemas";

function formatDuration(ms: number): string {
  if (ms < 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remSeconds = seconds % 60;
  return remSeconds === 0 ? `${minutes}m` : `${minutes}m ${remSeconds}s`;
}

// Keyed by ordinal. No k8s vocabulary in user-facing copy.
const STEP_DESCRIPTIONS: Record<number, string> = {
  0: "Waiting for a build slot",
  1: "Fetching your source",
  2: "Building the container image",
  3: "Publishing the image",
  4: "Releasing the new version",
  5: "Starting up and checking health",
  6: "Bringing your public URL online",
};

export function stepDescription(ordinal: number): string {
  return STEP_DESCRIPTIONS[ordinal] ?? "";
}

export function stepMeta(step: BuildStep): string {
  switch (step.status) {
    case BUILD_STEP_STATUS.SUCCEEDED:
      return step.startedAt && step.finishedAt
        ? formatDuration(
            new Date(step.finishedAt).getTime() -
              new Date(step.startedAt).getTime(),
          )
        : "done";
    case BUILD_STEP_STATUS.RUNNING:
      return "running...";
    case BUILD_STEP_STATUS.FAILED:
      return "failed";
    case BUILD_STEP_STATUS.SKIPPED:
      return "skipped";
    default:
      return "queued";
  }
}

export const isRunning = (s: PipelineStatus) => s === PIPELINE_STATUS.RUNNING;
export const isFailed = (s: PipelineStatus) => s === PIPELINE_STATUS.FAILED;
export const isSucceeded = (s: PipelineStatus) =>
  s === PIPELINE_STATUS.SUCCEEDED;
export const isFinished = (s: PipelineStatus) => isSucceeded(s) || isFailed(s);

const IN_PROGRESS_STEP_WEIGHT = 0.4;

export function progressPct(
  status: PipelineStatus,
  steps: ReadonlyArray<BuildStep>,
): number {
  if (steps.length === 0) return 0;
  const done = steps.filter(
    (s) => s.status === BUILD_STEP_STATUS.SUCCEEDED,
  ).length;
  if (isSucceeded(status)) return 100;
  if (isFailed(status)) return Math.round((done / steps.length) * 100);
  if (isRunning(status))
    return Math.round(((done + IN_PROGRESS_STEP_WEIGHT) / steps.length) * 100);
  return 0;
}
