import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { environment } from "./environments";
import { project } from "./projects";

// One row per first-class managed service (Postgres / Valkey / Object
// Store) attached to a project's environment. The synth payload + status
// live here; the actual K8s objects / R2 bucket are reconciled into
// existence by managed-service.service.ts.
//
// Distinct from `service` (tenant app code) and `service_deploy` (per-
// deploy audit log). Templates tier (NATS / Centrifugo / etc.) lives in
// a separate table when it ships.
export const managedService = pgTable(
  "managed_service",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    environmentId: text("environment_id")
      .notNull()
      .references(() => environment.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    // Synth input + provider-side identifiers (CNPG cluster name, R2
    // bucket name, etc.). Shape varies by kind; the service layer parses
    // with the kind-specific zod schema.
    spec: jsonb("spec").notNull(),
    status: text("status").notNull().default("pending"),
    statusMessage: text("status_message"),
    // Unified reachability. See NETWORK_SCOPES in @aliturki/stackberth-common. Databases
    // default to project (in-namespace only). public = LoadBalancer endpoint;
    // workspace = reach NetworkPolicy allowing same-org namespaces (lets an
    // app in a sibling project reach this database).
    networkScope: text("network_scope").notNull().default("project"),
    // Public-facing connection key written to consuming services'
    // service_env_var rows (e.g. DATABASE_URL, REDIS_URL). Stored so the
    // hard-delete path can unwind injected env vars without recomputing.
    envVarKey: text("env_var_key"),
    // Attach policy: all services in project (default) OR explicit list.
    // Mutually exclusive at the zod boundary; DB stores both fields plainly.
    attachToAllServices: boolean("attach_to_all_services")
      .notNull()
      .default(true),
    attachServiceIds: text("attach_service_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Credential-rotation state machine. Discriminated union persisted
    // as JSON; zod boundary validates shape (no SQL CHECK on JSON discriminator).
    passwordRotation: jsonb("password_rotation")
      .notNull()
      .default(sql`'{"state":"idle"}'::jsonb`),
    deletedAt: timestamp("deleted_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("managed_service_project_slug_uidx")
      .on(t.projectId, t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
    // Partial unique on env_var_key so a second managed-service of the same
    // kind in the same project must override the default.
    uniqueIndex("managed_service_project_env_var_key_uidx")
      .on(t.projectId, t.environmentId, t.envVarKey)
      .where(sql`${t.envVarKey} IS NOT NULL AND ${t.deletedAt} IS NULL`),
    index("managed_service_project_idx").on(t.projectId),
    index("managed_service_environment_idx").on(t.environmentId),
    index("managed_service_org_kind_idx").on(t.organizationId, t.kind),
    check(
      "managed_service_kind_check",
      sql`${t.kind} IN ('postgres', 'redis', 'object-store')`,
    ),
    check(
      "managed_service_status_check",
      sql`${t.status} IN ('pending', 'syncing', 'healthy', 'failed', 'superseded')`,
    ),
    check(
      "managed_service_network_scope_check",
      sql`${t.networkScope} IN ('public', 'project', 'workspace')`,
    ),
  ],
);

export type ManagedServiceRow = typeof managedService.$inferSelect;
export type ManagedServiceInsert = typeof managedService.$inferInsert;
