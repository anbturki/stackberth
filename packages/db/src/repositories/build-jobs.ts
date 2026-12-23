// Repository for the build_job queue. Two access patterns:
//
// 1. **Org-scoped reads** (route layer): getById, listByService - take
//    orgId and filter so cross-org probing returns 404.
// 2. **Cross-org writes** (worker layer): enqueue, claimQueuedBatch,
//    countInFlight, markStatus, supersedeQueuedForService - take no
//    orgId because the worker doesn't carry one. The serviceId gate
//    happens upstream when the route layer resolves the service.
//
// claimQueuedBatch uses FOR UPDATE SKIP LOCKED so multiple worker
// replicas don't double-claim. We additionally hold a global advisory
// lock per worker tick (see apps/api worker), making this defense-in-
// depth: even without the advisory lock the schema is multi-claimer
// safe.

import {
  BUILD_JOB_STATUS,
  type BuildJobStatus,
  IN_FLIGHT_BUILD_JOB_STATUSES,
  type OrgId,
} from "@aliturki/stackberth-common/schemas";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { getDb } from "../client";
import { notifyPipelineUpdate } from "../notify";
import {
  type BuildJobRow,
  buildJob,
  type NewBuildJobRow,
} from "../schema/build-jobs";
import { buildStepsRepository } from "./build-steps";

export type { BuildJobRow };

export type EnqueueBuildJobInput = Pick<
  NewBuildJobRow,
  | "organizationId"
  | "serviceId"
  | "environmentId"
  | "sourceKind"
  | "archiveKey"
  | "commitSha"
  | "commitMessage"
  | "commitAuthorLogin"
  | "branch"
  | "dockerfilePath"
  | "buildContext"
  | "buildArgs"
  | "triggeredBy"
>;

export type MarkBuildJobStatusPatch = Partial<
  Pick<
    BuildJobRow,
    | "status"
    | "statusMessage"
    | "imageRef"
    | "k8sJobName"
    | "k8sNamespace"
    | "serviceDeployId"
    | "startedAt"
    | "finishedAt"
  >
>;

const IN_FLIGHT_STATUS_VALUES =
  IN_FLIGHT_BUILD_JOB_STATUSES as ReadonlyArray<string>;

export const buildJobsRepository = {
  async enqueue(input: EnqueueBuildJobInput): Promise<BuildJobRow> {
    const db = getDb();
    const [row] = await db
      .insert(buildJob)
      .values({ ...input, status: BUILD_JOB_STATUS.QUEUED })
      .returning();
    if (!row) throw new Error("insert returned no row");
    // Pre-seed the step rows so the deployment page renders immediately
    // with all phases visible (queued/pending) instead of an empty list.
    await buildStepsRepository.seedForBuild(row.id);
    void notifyPipelineUpdate({
      kind: "build_job",
      id: row.id,
      serviceId: row.serviceId,
    });
    return row;
  },

  async getById(id: string, orgId: OrgId): Promise<BuildJobRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(buildJob)
      .where(and(eq(buildJob.id, id), eq(buildJob.organizationId, orgId)))
      .limit(1);
    return row ?? null;
  },

  async listByService(
    serviceId: string,
    orgId: OrgId,
    opts: { limit?: number } = {},
  ): Promise<BuildJobRow[]> {
    const db = getDb();
    const q = db
      .select()
      .from(buildJob)
      .where(
        and(
          eq(buildJob.serviceId, serviceId),
          eq(buildJob.organizationId, orgId),
        ),
      )
      .orderBy(desc(buildJob.queuedAt));
    return opts.limit ? q.limit(opts.limit) : q;
  },

  // FK cascade drops build_job rows but not the R2 objects they reference.
  // selectDistinct because multiple builds can share one archiveKey.
  async listArchiveKeysForService(
    serviceId: string,
    orgId: OrgId,
  ): Promise<string[]> {
    const db = getDb();
    const rows = await db
      .selectDistinct({ archiveKey: buildJob.archiveKey })
      .from(buildJob)
      .where(
        and(
          eq(buildJob.serviceId, serviceId),
          eq(buildJob.organizationId, orgId),
          isNotNull(buildJob.archiveKey),
        ),
      );
    return rows.map((r) => r.archiveKey).filter((k): k is string => k !== null);
  },

  // Cross-org: every archiveKey any build_job references, for the orphan-
  // archive GC sweep. A key present here is still owned and must never be
  // swept, regardless of the job's status.
  async listAllArchiveKeys(): Promise<string[]> {
    const db = getDb();
    const rows = await db
      .selectDistinct({ archiveKey: buildJob.archiveKey })
      .from(buildJob)
      .where(isNotNull(buildJob.archiveKey));
    return rows.map((r) => r.archiveKey).filter((k): k is string => k !== null);
  },

  // Worker: count rows the worker has claimed and is currently driving.
  // queued doesn't count - those haven't consumed a build slot yet.
  async countInFlight(): Promise<number> {
    const db = getDb();
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(buildJob)
      .where(inArray(buildJob.status, IN_FLIGHT_STATUS_VALUES));
    return row?.count ?? 0;
  },

  // Worker: atomically pick the oldest N queued rows and flip them to
  // cloning. SKIP LOCKED means concurrent worker replicas walk past rows
  // already being processed instead of blocking. Returns the claimed
  // rows (with status already updated to cloning + startedAt set).
  async claimQueuedBatch(slots: number): Promise<BuildJobRow[]> {
    if (slots <= 0) return [];
    const db = getDb();
    // Two-step on purpose. db.execute returns raw snake_case column
    // names (verified against installed drizzle-orm@0.45.2 - no auto
    // camelCase mapping on raw sql); a single-CTE RETURNING would hand
    // callers `service_id` / `organization_id` and break spawnJob. The
    // typed update() builder DOES map columns, so we take ids via raw
    // execute then drive the actual claim through the builder.
    const picked = await db.execute<{ id: string }>(sql`
      SELECT id FROM ${buildJob}
      WHERE status = ${BUILD_JOB_STATUS.QUEUED}
      ORDER BY queued_at ASC
      LIMIT ${slots}
      FOR UPDATE SKIP LOCKED
    `);
    const ids = (picked as unknown as Array<{ id: string }>).map((r) => r.id);
    if (ids.length === 0) return [];
    const rows = await db
      .update(buildJob)
      .set({ status: BUILD_JOB_STATUS.CLONING, startedAt: new Date() })
      .where(inArray(buildJob.id, ids))
      .returning();
    for (const row of rows) {
      await buildStepsRepository.transitionToStatus(
        row.id,
        row.status as BuildJobStatus,
      );
    }
    return rows;
  },

  // Update only the statusMessage without re-running step transitions.
  // Used to record post-terminal context (e.g. "build OK; deploy
  // emission failed: cluster.not_ready") without touching step rows.
  async updateStatusMessage(id: string, statusMessage: string): Promise<void> {
    const db = getDb();
    await db.update(buildJob).set({ statusMessage }).where(eq(buildJob.id, id));
  },

  // Worker + status watcher: cross-org write. The cross-org-ness is
  // intentional - webhooks and Pod state changes arrive without org
  // context. The caller has already gated via service ownership.
  async markStatus(
    id: string,
    patch: MarkBuildJobStatusPatch,
  ): Promise<BuildJobRow | null> {
    const db = getDb();
    const [row] = await db
      .update(buildJob)
      .set(patch)
      .where(eq(buildJob.id, id))
      .returning();
    if (row) {
      // Sync the step rows to whatever new status landed.
      await buildStepsRepository.transitionToStatus(
        row.id,
        row.status as BuildJobStatus,
        row.statusMessage ?? null,
      );
      void notifyPipelineUpdate({
        kind: "build_job",
        id: row.id,
        serviceId: row.serviceId,
      });
    }
    return row ?? null;
  },

  // Cancel-on-second-push (the existing supersede logic, extended to
  // builds). Marks every queued + in-flight row for this service as
  // cancelled. Caller is responsible for deleting the K8s Job for any
  // rows that already had one spawned.
  async supersedeQueuedForService(serviceId: string): Promise<BuildJobRow[]> {
    const db = getDb();
    const rows = await db
      .update(buildJob)
      .set({
        status: BUILD_JOB_STATUS.CANCELLED,
        statusMessage: "superseded by later push",
        finishedAt: new Date(),
      })
      .where(
        and(
          eq(buildJob.serviceId, serviceId),
          inArray(buildJob.status, [
            BUILD_JOB_STATUS.QUEUED,
            ...IN_FLIGHT_STATUS_VALUES,
          ] as ReadonlyArray<string>),
        ),
      )
      .returning();
    for (const row of rows) {
      await buildStepsRepository.transitionToStatus(
        row.id,
        row.status as BuildJobStatus,
        row.statusMessage ?? null,
      );
      void notifyPipelineUpdate({
        kind: "build_job",
        id: row.id,
        serviceId: row.serviceId,
      });
    }
    return rows;
  },

  // Cross-org single-row read for the pipeline-events LISTEN handler.
  // The notify payload carries no org context; the SSE subscribe layer
  // gates org ownership via the serviceId. Use only from background
  // listeners, never from a route.
  async findAnyById(id: string): Promise<BuildJobRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(buildJob)
      .where(eq(buildJob.id, id))
      .limit(1);
    return row ?? null;
  },

  // For the status watcher: list every row the worker currently has in
  // flight. Sorted oldest first so the watcher progresses oldest jobs
  // first if it ever falls behind.
  async listInFlight(): Promise<BuildJobRow[]> {
    const db = getDb();
    return db
      .select()
      .from(buildJob)
      .where(inArray(buildJob.status, IN_FLIGHT_STATUS_VALUES))
      .orderBy(asc(buildJob.startedAt));
  },
};
