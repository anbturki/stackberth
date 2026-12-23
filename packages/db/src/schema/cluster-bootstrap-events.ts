import { createId } from "@paralleldrive/cuid2";
import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { hostCluster } from "./host-clusters";

// Append-only progress log written by install.sh. One row per stage
// start/end/error. Cluster detail page polls + renders a stepper.
export const clusterBootstrapEvent = pgTable(
  "cluster_bootstrap_event",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    hostClusterId: text("host_cluster_id")
      .notNull()
      .references(() => hostCluster.id, { onDelete: "cascade" }),
    // Lets us separate events of different install attempts on the same
    // cluster; null only for synthesized rows (none today).
    deviceCode: text("device_code"),
    stage: text("stage").notNull(),
    status: text("status").notNull(),
    message: text("message"),
    durationMs: integer("duration_ms"),
    occurredAt: timestamp("occurred_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("cluster_bootstrap_event_cluster_time_idx").on(
      t.hostClusterId,
      t.occurredAt,
    ),
  ],
);

export type ClusterBootstrapEventRow =
  typeof clusterBootstrapEvent.$inferSelect;
export type ClusterBootstrapEventInsert =
  typeof clusterBootstrapEvent.$inferInsert;
