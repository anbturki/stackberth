import { createId } from "@paralleldrive/cuid2";
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { hostClusterAddon } from "./host-cluster-addons";

// Append-only stage log for an addon install. Reconciler tails the Helm Job's
// pod logs, parses `>>>STAGE:<stage>:<status>:<unix>:<ms>:<msg>` markers, and
// upserts rows. (addonId, stage, status) is unique so re-reads dedupe.
export const hostClusterAddonEvent = pgTable(
  "host_cluster_addon_event",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    hostClusterAddonId: text("host_cluster_addon_id")
      .notNull()
      .references(() => hostClusterAddon.id, { onDelete: "cascade" }),
    stage: text("stage").notNull(),
    status: text("status").notNull(),
    message: text("message"),
    durationMs: integer("duration_ms"),
    occurredAt: timestamp("occurred_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("host_cluster_addon_event_addon_time_idx").on(
      t.hostClusterAddonId,
      t.occurredAt,
    ),
    uniqueIndex("host_cluster_addon_event_addon_stage_status_uidx").on(
      t.hostClusterAddonId,
      t.stage,
      t.status,
    ),
  ],
);

export type HostClusterAddonEventRow =
  typeof hostClusterAddonEvent.$inferSelect;
export type HostClusterAddonEventInsert =
  typeof hostClusterAddonEvent.$inferInsert;
