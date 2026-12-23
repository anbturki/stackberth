import type { PreflightSummary } from "@aliturki/stackberth-common/schemas";
import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { hostCluster } from "./host-clusters";

// Binds a Better Auth user_code to a host_cluster at install-time so the
// admin approval is one-click (no cluster picker). Created by
// /api/cluster-bootstrap/device-init right after Better Auth issues the
// device code; deleted on approve/deny or when the device code expires.
export const deviceAuthIntent = pgTable("device_auth_intent", {
  userCode: text("user_code").primaryKey(),
  hostClusterId: text("host_cluster_id")
    .notNull()
    .references(() => hostCluster.id, { onDelete: "cascade" }),
  // 'server' bootstraps a K3s control plane; 'agent' joins an existing one.
  // Read by the approve page to label the action, and by the post-approval
  // flow to dispatch to /issue vs /issue-join.
  requestedRole: text("requested_role").notNull().default("server"),
  // Structured preflight checks (kernel, RAM, firewall, outbound) posted by
  // install.sh / join.sh at bind-intent time. Surfaced on the admin approval
  // page so the operator sees warnings before clicking Approve. Untrusted
  // until reviewed (bind-intent is public); cap at 64 entries server-side.
  preflightSummary: jsonb("preflight_summary").$type<PreflightSummary>(),
  expiresAt: timestamp("expires_at", {
    mode: "date",
    withTimezone: true,
  }).notNull(),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type DeviceAuthIntentRow = typeof deviceAuthIntent.$inferSelect;
export type DeviceAuthIntentInsert = typeof deviceAuthIntent.$inferInsert;
