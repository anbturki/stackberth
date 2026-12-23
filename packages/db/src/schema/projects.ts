import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { cluster } from "./clusters";

export const project = pgTable(
  "project",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    // Set only for vcluster-mode projects (reserved adapter). namespace-mode
    // projects carry no cluster row; the host cluster is resolved via the
    // org's tenant by the deploy-target port.
    clusterId: text("cluster_id").references(() => cluster.id, {
      onDelete: "cascade",
    }),
    networkPolicyPosture: text("network_policy_posture")
      .notNull()
      .default("deny_by_default"),
    deletedAt: timestamp("deleted_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
  },
  (t) => [
    // Partial index: a slug can be reused once the prior project is
    // soft-deleted. Soft-delete rows live forever for audit but stop
    // claiming the slug.
    uniqueIndex("project_org_slug_uidx")
      .on(t.organizationId, t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
    index("project_org_idx").on(t.organizationId),
  ],
);

export type ProjectRow = typeof project.$inferSelect;
export type ProjectInsert = typeof project.$inferInsert;
