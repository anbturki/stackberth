// Per-build_job step rows. Pre-seeded as "queued" at enqueue, transitioned
// by the orchestrator on each build_job.status change.

import {
  BUILD_JOB_STATUS,
  BUILD_STEP_STATUS,
  BUILD_STEPS,
  type BuildJobStatus,
  type BuildStepStatus,
  TERMINAL_BUILD_JOB_STATUSES,
} from "@aliturki/stackberth-common/schemas";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { getDb } from "../client";
import { type BuildStepRow, buildStep } from "../schema/build-steps";

export type { BuildStepRow };

const RUNNING = BUILD_STEP_STATUS.RUNNING;
const SUCCEEDED = BUILD_STEP_STATUS.SUCCEEDED;
const FAILED = BUILD_STEP_STATUS.FAILED;
const SKIPPED = BUILD_STEP_STATUS.SKIPPED;
const QUEUED = BUILD_STEP_STATUS.QUEUED;

const QUEUED_STATUS = BUILD_JOB_STATUS.QUEUED;
const FAILED_STATUS = BUILD_JOB_STATUS.FAILED;
const CANCELLED_STATUS = BUILD_JOB_STATUS.CANCELLED;

function stepIndexForStatus(status: BuildJobStatus): number {
  return BUILD_STEPS.findIndex((s) => s.representsStatus === status);
}

// Ordinals of steps that the orchestrator drives manually (representsStatus
// === null). transitionToStatus must not auto-mark these as
// SUCCEEDED/SKIPPED on terminal build_job transitions: that would race
// the manual driver and clobber its result.
const MANUAL_STEP_ORDINALS = BUILD_STEPS.filter(
  (s) => s.representsStatus === null,
).map((s) => s.ordinal);

export const buildStepsRepository = {
  // Seed once per build_job. Idempotent via the (build_job_id, ordinal)
  // unique index + ON CONFLICT DO NOTHING.
  async seedForBuild(buildJobId: string): Promise<void> {
    const db = getDb();
    const now = new Date();
    const rows = BUILD_STEPS.map((s) => ({
      buildJobId,
      ordinal: s.ordinal,
      name: s.name,
      // Step 0 (queue wait) starts running immediately; rest stay queued.
      status: s.ordinal === 0 ? RUNNING : QUEUED,
      startedAt: s.ordinal === 0 ? now : null,
    }));
    await db.insert(buildStep).values(rows).onConflictDoNothing();
  },

  async listByBuild(buildJobId: string): Promise<BuildStepRow[]> {
    const db = getDb();
    return db
      .select()
      .from(buildStep)
      .where(eq(buildStep.buildJobId, buildJobId))
      .orderBy(asc(buildStep.ordinal));
  },

  // Batched (single query) lookup for N build_jobs. Used by the list +
  // pipeline-stream snapshot endpoints to attach pipelineStatus without
  // an N+1 fetch.
  async listByBuildIds(
    buildJobIds: string[],
  ): Promise<Map<string, BuildStepRow[]>> {
    const out = new Map<string, BuildStepRow[]>();
    if (buildJobIds.length === 0) return out;
    const db = getDb();
    const rows = await db
      .select()
      .from(buildStep)
      .where(inArray(buildStep.buildJobId, buildJobIds))
      .orderBy(asc(buildStep.ordinal));
    for (const r of rows) {
      const arr = out.get(r.buildJobId) ?? [];
      arr.push(r);
      out.set(r.buildJobId, arr);
    }
    return out;
  },

  async getById(stepId: string): Promise<BuildStepRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(buildStep)
      .where(eq(buildStep.id, stepId))
      .limit(1);
    return row ?? null;
  },

  // Idempotent: never overwrites an existing non-null log (first capture
  // wins, so retries/reconciles don't blow away the original).
  async setLogIfEmpty(stepId: string, logBytes: string): Promise<void> {
    const db = getDb();
    await db
      .update(buildStep)
      .set({ logBytes })
      .where(and(eq(buildStep.id, stepId), sql`${buildStep.logBytes} IS NULL`));
  },

  // Same as setLogIfEmpty but addressable by (buildJobId, ordinal) so
  // manual-step drivers (service-deploy, pod-readiness-watcher) don't
  // need to look up the step row id first.
  async setStepLogIfEmpty(
    buildJobId: string,
    ordinal: number,
    logBytes: string,
  ): Promise<void> {
    const db = getDb();
    await db
      .update(buildStep)
      .set({ logBytes })
      .where(
        and(
          eq(buildStep.buildJobId, buildJobId),
          eq(buildStep.ordinal, ordinal),
          sql`${buildStep.logBytes} IS NULL`,
        ),
      );
  },

  // Reconcile step rows to the current build_job status. Closes any
  // earlier-or-equal-ordinal step that is still "running"; opens the
  // step whose representsStatus matches the new status. On terminal
  // build status (succeeded/failed/cancelled): close the active step
  // and mark any remaining queued steps SKIPPED (failed/cancelled) or
  // SUCCEEDED (succeeded - everything ran).
  async transitionToStatus(
    buildJobId: string,
    newStatus: BuildJobStatus,
    statusMessage: string | null = null,
  ): Promise<void> {
    const db = getDb();
    const now = new Date();
    const targetIdx = stepIndexForStatus(newStatus);
    const isTerminal = TERMINAL_BUILD_JOB_STATUSES.includes(newStatus);
    const isFailureTerminal =
      newStatus === FAILED_STATUS || newStatus === CANCELLED_STATUS;

    // Close steps before the target as SUCCEEDED.
    // Open the step at targetIdx as RUNNING.
    // Leave later steps alone (queued).
    if (!isTerminal && targetIdx >= 0) {
      // 1. Close any running step with ordinal < targetIdx.
      await db
        .update(buildStep)
        .set({ status: SUCCEEDED, finishedAt: now })
        .where(
          and(
            eq(buildStep.buildJobId, buildJobId),
            eq(buildStep.status, RUNNING),
            sql`${buildStep.ordinal} < ${targetIdx}`,
          ),
        );
      // 2. Mark earlier queued steps as succeeded too (in case we
      // jumped a state, e.g. queue tick was fast).
      await db
        .update(buildStep)
        .set({ status: SUCCEEDED, startedAt: now, finishedAt: now })
        .where(
          and(
            eq(buildStep.buildJobId, buildJobId),
            eq(buildStep.status, QUEUED),
            sql`${buildStep.ordinal} < ${targetIdx}`,
          ),
        );
      // 3. Open the target step.
      await db
        .update(buildStep)
        .set({ status: RUNNING, startedAt: now })
        .where(
          and(
            eq(buildStep.buildJobId, buildJobId),
            eq(buildStep.ordinal, targetIdx),
            eq(buildStep.status, QUEUED),
          ),
        );
      return;
    }

    // Terminal path. Close any running step. Mark queued steps that
    // belong to the build_job lifecycle (representsStatus != null) as
    // succeeded (build succeeded) or skipped (failed/cancelled). Manual
    // steps stay queued so the orchestrator's manual driver owns them.
    const remainingStatus = isFailureTerminal ? SKIPPED : SUCCEEDED;
    await db
      .update(buildStep)
      .set({
        status: isFailureTerminal ? FAILED : SUCCEEDED,
        finishedAt: now,
        statusMessage,
      })
      .where(
        and(
          eq(buildStep.buildJobId, buildJobId),
          eq(buildStep.status, RUNNING),
        ),
      );
    if (isFailureTerminal && MANUAL_STEP_ORDINALS.length > 0) {
      // Build never made it past push - skip the manual deploy step too.
      await db
        .update(buildStep)
        .set({ status: SKIPPED, finishedAt: now })
        .where(
          and(
            eq(buildStep.buildJobId, buildJobId),
            eq(buildStep.status, QUEUED),
          ),
        );
    } else {
      const whereClause =
        MANUAL_STEP_ORDINALS.length > 0
          ? and(
              eq(buildStep.buildJobId, buildJobId),
              eq(buildStep.status, QUEUED),
              notInArray(buildStep.ordinal, MANUAL_STEP_ORDINALS),
            )
          : and(
              eq(buildStep.buildJobId, buildJobId),
              eq(buildStep.status, QUEUED),
            );
      await db
        .update(buildStep)
        .set({ status: remainingStatus, finishedAt: now })
        .where(whereClause);
    }
  },

  // Manual step driver. The orchestrator calls this for steps whose
  // representsStatus is null (the post-build Deploy + Run steps) so
  // transitionToStatus doesn't clobber them.
  async setStepStatus(
    buildJobId: string,
    ordinal: number,
    status: BuildStepStatus,
    statusMessage: string | null = null,
  ): Promise<void> {
    const db = getDb();
    const now = new Date();
    const patch: Partial<BuildStepRow> = { status, statusMessage };
    if (status === RUNNING) patch.startedAt = now;
    if (status === SUCCEEDED || status === FAILED || status === SKIPPED) {
      patch.finishedAt = now;
    }
    await db
      .update(buildStep)
      .set(patch)
      .where(
        and(
          eq(buildStep.buildJobId, buildJobId),
          eq(buildStep.ordinal, ordinal),
        ),
      );
  },
};

// Re-export for callers that want the canonical "queued" name.
export { QUEUED_STATUS };
