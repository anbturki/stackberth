import { createId } from "@paralleldrive/cuid2";
import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { environment } from "./environments";
import { serviceDeploy } from "./service-deploys";
import { service } from "./services";

// Per-build event: one row per (commitSha, service, attempt). The queue
// surface for stackberth's in-cluster BuildKit pipeline. Workers claim queued rows via SELECT ... FOR
// UPDATE SKIP LOCKED under a PG advisory lock; status transitions on
// each Pod state change. service.imageRef is the "last successful" view;
// this table is the durable per-build record.
//
// status text (not enum): adding a new state is just data, not a
// migration. Same rationale as cluster.status and service_deploy.status.
//
// status lifecycle:
//   queued -> cloning -> building -> pushing -> succeeded
//                                             -> failed
//                                             -> cancelled
export const buildJob = pgTable(
  "build_job",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    serviceId: text("service_id")
      .notNull()
      .references(() => service.id, { onDelete: "cascade" }),
    environmentId: text("environment_id")
      .notNull()
      .references(() => environment.id, { onDelete: "cascade" }),
    // Set when the build succeeds and a deploy row is created for it.
    // Nullable because the deploy row is created post-build.
    serviceDeployId: text("service_deploy_id").references(
      () => serviceDeploy.id,
      { onDelete: "set null" },
    ),

    // Source: "git" (clone) or "upload" (fetch archiveKey from storage).
    // See SOURCE_KIND in @aliturki/stackberth-common. Snapshotted from the service at
    // enqueue time so a run uses what was set then.
    sourceKind: text("source_kind").notNull().default("git"),
    archiveKey: text("archive_key"),

    // Git-source fields, nullable: an upload build has no commit/branch.
    commitSha: text("commit_sha"),
    commitMessage: text("commit_message"),
    commitAuthorLogin: text("commit_author_login"),
    branch: text("branch"),

    // Build inputs snapshotted at enqueue time. Service config can drift
    // between enqueue and run; we want the run to use what was set then.
    dockerfilePath: text("dockerfile_path").notNull(),
    buildContext: text("build_context").notNull(),
    buildArgs: jsonb("build_args").$type<Record<string, string>>(),

    status: text("status").notNull(),
    statusMessage: text("status_message"),
    triggeredBy: text("triggered_by").notNull(),

    // Output of the build. Set when push succeeds.
    imageRef: text("image_ref"),

    // K8s side. Set when the worker has spawned a Job.
    k8sJobName: text("k8s_job_name"),
    k8sNamespace: text("k8s_namespace"),

    queuedAt: timestamp("queued_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    startedAt: timestamp("started_at", { mode: "date", withTimezone: true }),
    finishedAt: timestamp("finished_at", { mode: "date", withTimezone: true }),
  },
  (t) => [
    index("build_job_service_idx").on(t.serviceId),
    index("build_job_environment_idx").on(t.environmentId),
    index("build_job_status_queued_at_idx").on(t.status, t.queuedAt),
    index("build_job_org_idx").on(t.organizationId),
  ],
);

export type BuildJobRow = typeof buildJob.$inferSelect;
export type NewBuildJobRow = typeof buildJob.$inferInsert;
