import { DEFAULT_INGRESS_CLASS } from "@aliturki/stackberth-common/constants";
import type { ResourceOverrides } from "@aliturki/stackberth-common/schemas";
import { createId } from "@paralleldrive/cuid2";
import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";

// Per-org vCluster (or in future: host / external). `kind` is left as a
// text column rather than an enum because reversing an enum drop is a
// schema migration; adding a new variant is just text.
//
// `securityTemplateRevision` lets us detect drift between the templates
// the cluster was provisioned with and the current ones.
export const cluster = pgTable(
  "cluster",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    kind: text("kind").notNull(),
    // Pricing/sizing plan. Orthogonal to kind: a vcluster cluster can be
    // hobby or pro; dedicated implies kind="host".
    tier: text("tier").notNull().default("hobby"),
    // Admin-set deep-merge overrides on top of the tier template's defaults.
    resourceOverrides: jsonb("resource_overrides").$type<ResourceOverrides>(),
    hostNamespace: text("host_namespace").notNull(),
    vclusterName: text("vcluster_name").notNull(),
    // Ingress controller this cluster's synthesized tenant Ingresses target.
    ingressClassName: text("ingress_class_name")
      .notNull()
      .default(DEFAULT_INGRESS_CLASS),
    status: text("status").notNull(),
    statusMessage: text("status_message"),
    kubeconfigSecretRef: text("kubeconfig_secret_ref"),
    securityTemplateRevision: text("security_template_revision"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    readyAt: timestamp("ready_at", { mode: "date", withTimezone: true }),
  },
  (t) => [
    index("cluster_org_idx").on(t.organizationId),
    uniqueIndex("cluster_org_slug_unique").on(t.organizationId, t.slug),
  ],
);

export type ClusterRow = typeof cluster.$inferSelect;
export type NewClusterRow = typeof cluster.$inferInsert;
