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

// Env-wide env vars. Apply to every service in this environment.
// Precedence at deploy: project < environment < service.
export const environmentEnvVar = pgTable(
  "environment_env_var",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    environmentId: text("environment_id")
      .notNull()
      .references(() => environment.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    valueCt: bytea("value_ct").notNull(),
    isSecret: boolean("is_secret").notNull().default(true),
    scope: text("scope").notNull().default("runtime"),
    source: text("source").notNull().default("user"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("environment_env_var_env_key_uidx").on(t.environmentId, t.key),
    index("environment_env_var_env_idx").on(t.environmentId),
  ],
);

export type EnvironmentEnvVarRow = typeof environmentEnvVar.$inferSelect;
export type EnvironmentEnvVarInsert = typeof environmentEnvVar.$inferInsert;
