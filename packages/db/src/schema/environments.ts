import type { SleepSchedule } from "@aliturki/stackberth-common/constants";
import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { project } from "./projects";

// Deploy axis within a Project. Every Project auto-gets a `production`
// environment at create time; non-prod envs (staging, preview-pr-*) are
// added later. Env vars / deploys / build jobs all scope to one of
// these via environment_id.
export const environment = pgTable(
  "environment",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    isProduction: boolean("is_production").notNull().default(false),
    // Scheduled downscale policy (kube-green SleepInfo). See SLEEP_SCHEDULES in
    // @aliturki/stackberth-common. Production environments never sleep (CHECK below).
    sleepSchedule: text("sleep_schedule")
      .$type<SleepSchedule>()
      .notNull()
      .default("off"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("environment_project_slug_uidx").on(t.projectId, t.slug),
    check(
      "environment_sleep_schedule_check",
      sql`${t.sleepSchedule} IN ('off', 'nights', 'nights-weekends')`,
    ),
    // Production must never be put to sleep on a schedule. Mirrors the
    // service-layer guard + zod refine.
    check(
      "environment_no_prod_sleep",
      sql`NOT ${t.isProduction} OR ${t.sleepSchedule} = 'off'`,
    ),
  ],
);

export type EnvironmentRow = typeof environment.$inferSelect;
export type EnvironmentInsert = typeof environment.$inferInsert;
