import {
  ADDON_STATE,
  HOST_CLUSTER_ADDON_KINDS,
  HOST_CLUSTER_ADDON_STATES,
} from "@aliturki/stackberth-common/constants";
import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { hostCluster } from "./host-clusters";

export const hostClusterAddon = pgTable(
  "host_cluster_addon",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    hostClusterId: text("host_cluster_id")
      .notNull()
      .references(() => hostCluster.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: HOST_CLUSTER_ADDON_KINDS }).notNull(),
    state: text("state", { enum: HOST_CLUSTER_ADDON_STATES })
      .notNull()
      .default(ADDON_STATE.pending),
    helmReleaseName: text("helm_release_name").notNull(),
    helmReleaseLabel: text("helm_release_label").notNull(),
    namespace: text("namespace").notNull(),
    chartRepo: text("chart_repo").notNull(),
    chartName: text("chart_name").notNull(),
    chartVersion: text("chart_version").notNull(),
    valuesJson: jsonb("values_json").notNull().default({}),
    // Cleared after the Job's terminal state is reconciled so the next
    // attempt can reuse the slot without colliding with a stale Job name.
    activeJobName: text("active_job_name"),
    errorMessage: text("error_message"),
    installedAt: timestamp("installed_at", {
      mode: "date",
      withTimezone: true,
    }),
    deletedAt: timestamp("deleted_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("host_cluster_addon_cluster_kind_uidx")
      .on(t.hostClusterId, t.kind)
      .where(sql`${t.deletedAt} IS NULL`),
    index("host_cluster_addon_cluster_idx").on(t.hostClusterId),
    check(
      "host_cluster_addon_kind_check",
      sql.raw(
        `kind IN (${HOST_CLUSTER_ADDON_KINDS.map((k) => `'${k}'`).join(", ")})`,
      ),
    ),
    check(
      "host_cluster_addon_state_check",
      sql.raw(
        `state IN (${HOST_CLUSTER_ADDON_STATES.map((s) => `'${s}'`).join(", ")})`,
      ),
    ),
  ],
);

export type HostClusterAddonRow = typeof hostClusterAddon.$inferSelect;
export type HostClusterAddonInsert = typeof hostClusterAddon.$inferInsert;
