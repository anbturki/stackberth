import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { hostCluster } from "./host-clusters";

// One box that joined a host_cluster, server (control-plane) or agent
// (worker). 'server'/'agent' match the K3s CLI flags verbatim so join.sh
// can use the role string directly without translation.
export const clusterNode = pgTable(
  "cluster_node",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    hostClusterId: text("host_cluster_id")
      .notNull()
      .references(() => hostCluster.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    // Tailscale hostname; stored separately from the k8s node name because
    // the latter is populated only after join.sh handback (k3s assigns it
    // from --node-name, which we set to the tailscale hostname).
    hostname: text("hostname").notNull(),
    k3sNodeName: text("k3s_node_name"),
    // The node's advertised ExternalIP (K3s --node-external-ip), tracked by the
    // cluster-node informer. A change here re-triggers the app-DNS resync so the
    // tenant wildcard follows node IP churn without operator intervention.
    publicIp: text("public_ip"),
    joinState: text("join_state").notNull().default("pending"),
    joinError: text("join_error"),
    joinedAt: timestamp("joined_at", { mode: "date", withTimezone: true }),
    // Updated by the cluster-node informer when the K8s Node's Ready
    // condition flips. Stale value means informer is behind or cluster
    // unreachable; not a fatal signal on its own.
    lastSeenAt: timestamp("last_seen_at", {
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
    uniqueIndex("cluster_node_host_cluster_hostname_uidx")
      .on(t.hostClusterId, t.hostname)
      .where(sql`${t.deletedAt} IS NULL`),
    index("cluster_node_host_cluster_idx").on(t.hostClusterId),
  ],
);

export type ClusterNodeRow = typeof clusterNode.$inferSelect;
export type ClusterNodeInsert = typeof clusterNode.$inferInsert;
