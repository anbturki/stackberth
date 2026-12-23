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
import { project } from "./projects";

// Project-wide env vars. Apply to every environment and every service in
// the project. Precedence at deploy: project < environment < service.
export const projectEnvVar = pgTable(
  "project_env_var",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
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
    uniqueIndex("project_env_var_project_key_uidx").on(t.projectId, t.key),
    index("project_env_var_project_idx").on(t.projectId),
  ],
);

export type ProjectEnvVarRow = typeof projectEnvVar.$inferSelect;
export type ProjectEnvVarInsert = typeof projectEnvVar.$inferInsert;
