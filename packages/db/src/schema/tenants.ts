import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  boolean,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const tenant = pgTable(
  "tenant",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    logoUrl: text("logo_url"),
    primaryColor: text("primary_color"),
    secondaryColor: text("secondary_color"),
    customDomain: text("custom_domain"),
    customDomainStatus: text("custom_domain_status"),
    cfHostnameId: text("cf_hostname_id"),
    // Platform-issued subdomain prefix (e.g. "acme" -> "acme.example.com").
    // Editable post-create; nullable to allow upgrading existing rows without
    // a backfill of stale slug-derived defaults. Server provisions the
    // corresponding DNS record via tenant-subdomain-sync.service.
    subdomain: text("subdomain"),
    cfDnsRecordId: text("cf_dns_record_id"),
    hostClusterId: text("host_cluster_id"),
    whiteLabel: boolean("white_label").notNull().default(false),
    // Gates auto-provisioning of a personal org for a user landing on this
    // tenant's host with no membership. false = operator/invite-only (default);
    // true = open self-serve. The platform tenant defaults false.
    allowSelfServeSignup: boolean("allow_self_serve_signup")
      .notNull()
      .default(false),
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
    uniqueIndex("tenant_slug_uidx")
      .on(t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
    uniqueIndex("tenant_custom_domain_uidx")
      .on(t.customDomain)
      .where(sql`${t.deletedAt} IS NULL AND ${t.customDomain} IS NOT NULL`),
    uniqueIndex("tenant_cf_hostname_id_uidx")
      .on(t.cfHostnameId)
      .where(sql`${t.cfHostnameId} IS NOT NULL`),
    uniqueIndex("tenant_subdomain_uidx")
      .on(t.subdomain)
      .where(sql`${t.deletedAt} IS NULL AND ${t.subdomain} IS NOT NULL`),
    uniqueIndex("tenant_cf_dns_record_id_uidx")
      .on(t.cfDnsRecordId)
      .where(sql`${t.cfDnsRecordId} IS NOT NULL`),
  ],
);

export type TenantRow = typeof tenant.$inferSelect;
export type TenantInsert = typeof tenant.$inferInsert;
