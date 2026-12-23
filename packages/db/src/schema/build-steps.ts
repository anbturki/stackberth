import { createId } from "@paralleldrive/cuid2";
import {
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { buildJob } from "./build-jobs";

// One row per named phase of a build_job. Mirrors Expo/Vercel/Railway:
// each row shows status + duration + (later) its log block on the
// deployment detail page. Pre-seeded as "queued" when the build_job is
// enqueued; transitioned by the orchestrator on each status change.
//
// status text (not enum) for the same reason as build_job.status -
// adding a state is data, not migration.
//   queued -> running -> succeeded
//                     -> failed
//                     -> skipped
export const buildStep = pgTable(
  "build_step",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    buildJobId: text("build_job_id")
      .notNull()
      .references(() => buildJob.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("queued"),
    startedAt: timestamp("started_at", { mode: "date", withTimezone: true }),
    finishedAt: timestamp("finished_at", { mode: "date", withTimezone: true }),
    statusMessage: text("status_message"),
    // Captured stdout for this step. Inline TEXT for v1 simplicity;
    // BuildKit logs run a few hundred KB worst case, well under Postgres'
    // ~1GB TOAST limit. Switch to R2 if a step ever exceeds ~5MB.
    logBytes: text("log_bytes"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("build_step_job_ordinal_uidx").on(t.buildJobId, t.ordinal),
  ],
);

export type BuildStepRow = typeof buildStep.$inferSelect;
export type NewBuildStepRow = typeof buildStep.$inferInsert;
