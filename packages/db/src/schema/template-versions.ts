import { createId } from "@paralleldrive/cuid2";
import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { template } from "./templates";

// One row per published version of a template. `spec` is a JSONB
// payload validated by templateSpecSchema at the service boundary,
// not by a DB CHECK.
export const templateVersion = pgTable(
  "template_version",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    templateId: text("template_id")
      .notNull()
      .references(() => template.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    spec: jsonb("spec").notNull(),
    deprecatedAt: timestamp("deprecated_at", {
      mode: "date",
      withTimezone: true,
    }),
    removedAt: timestamp("removed_at", { mode: "date", withTimezone: true }),
    publishedAt: timestamp("published_at", {
      mode: "date",
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("template_version_template_version_uidx").on(
      t.templateId,
      t.version,
    ),
    index("template_version_template_idx").on(t.templateId),
  ],
);

export type TemplateVersionRow = typeof templateVersion.$inferSelect;
export type TemplateVersionInsert = typeof templateVersion.$inferInsert;
