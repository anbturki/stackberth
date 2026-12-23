import { createId } from "@paralleldrive/cuid2";
import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { bytea } from "./column-types";
import { environment } from "./environments";
import { service } from "./services";

// Tenant-managed environment variables, scoped per (service, environment, key).
// Values are AES-256-GCM ciphertext under the per-org DEK (see
// organization_secret_dek + envelope.ts). AAD binds each row to its
// coordinates so a swapped ciphertext fails decryption.
//
// scope drives where the value is materialised:
//   runtime - injected into the deployed pod's Secret (tenant-secrets-reconciler)
//   build   - injected as --build-arg into the BuildKit Job
//   both    - both paths
//
// source drives the UI lock + guards the env-var service from overwriting
// machine-owned rows:
//   user    - human-entered via UI / API
//   managed - injected by a managed-resource binding or template instance
// sourceLinkId is a dead column, to be dropped with a later schema rename.
export const serviceEnvVar = pgTable(
  "service_env_var",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    serviceId: text("service_id")
      .notNull()
      .references(() => service.id, { onDelete: "cascade" }),
    environmentId: text("environment_id")
      .notNull()
      .references(() => environment.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    valueCt: bytea("value_ct").notNull(),
    isSecret: boolean("is_secret").notNull().default(true),
    scope: text("scope").notNull().default("runtime"),
    source: text("source").notNull().default("user"),
    sourceLinkId: text("source_link_id"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("service_env_var_service_env_key_uidx").on(
      t.serviceId,
      t.environmentId,
      t.key,
    ),
    index("service_env_var_service_env_idx").on(t.serviceId, t.environmentId),
  ],
);

export type ServiceEnvVarRow = typeof serviceEnvVar.$inferSelect;
export type ServiceEnvVarInsert = typeof serviceEnvVar.$inferInsert;

export const SERVICE_ENV_VAR_SCOPE = {
  RUNTIME: "runtime",
  BUILD: "build",
  BOTH: "both",
} as const;
export type ServiceEnvVarScope =
  (typeof SERVICE_ENV_VAR_SCOPE)[keyof typeof SERVICE_ENV_VAR_SCOPE];

// LISTEN/NOTIFY channel for the tenant-secrets-reconciler. Payload is
// the affected service id; subscribers re-fetch all rows for that
// service. See packages/db/src/notify.ts for the existing pipeline
// channel pattern.
export const SERVICE_ENV_NOTIFY_CHANNEL = "service_env_changed";
