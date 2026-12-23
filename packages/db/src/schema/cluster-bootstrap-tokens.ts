import { createId } from "@paralleldrive/cuid2";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { hostCluster } from "./host-clusters";

// Binds a Better Auth device_code (RFC 8628) to a host_cluster + the admin
// who approved it. Single-use: consumed_at flips on first credential fetch.
// The Better Auth deviceCode row is deleted as soon as /device/token issues
// a session, so we keep our own binding keyed by the deviceCode VALUE (not
// the deviceCode row id) - the CLI still knows that value from /device/code.
export const clusterBootstrapToken = pgTable("cluster_bootstrap_token", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => createId()),
  hostClusterId: text("host_cluster_id")
    .notNull()
    .references(() => hostCluster.id, { onDelete: "cascade" }),
  deviceCode: text("device_code").notNull().unique(),
  approvedByUserId: text("approved_by_user_id")
    .notNull()
    .references(() => user.id, { onDelete: "restrict" }),
  // Copied from device_auth_intent.requestedRole at approve; lets /issue and
  // /issue-join refuse cross-role calls (defense in depth, not the only gate).
  requestedRole: text("requested_role").notNull().default("server"),
  expiresAt: timestamp("expires_at", {
    mode: "date",
    withTimezone: true,
  }).notNull(),
  consumedAt: timestamp("consumed_at", { mode: "date", withTimezone: true }),
  handbackConsumedAt: timestamp("handback_consumed_at", {
    mode: "date",
    withTimezone: true,
  }),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type ClusterBootstrapTokenRow =
  typeof clusterBootstrapToken.$inferSelect;
export type ClusterBootstrapTokenInsert =
  typeof clusterBootstrapToken.$inferInsert;
