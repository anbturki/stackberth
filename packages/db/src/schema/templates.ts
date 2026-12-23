import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";

// organization_id IS NULL rows are stackberth-authored builtins; visibility='public' enables cross-org install.
export const template = pgTable(
  "template",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull(),
    icon: text("icon"),
    visibility: text("visibility").notNull().default("private"),
    createdBy: text("created_by").references(() => user.id),
    deletedAt: timestamp("deleted_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("template_org_slug_uidx")
      .on(t.organizationId, t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
    uniqueIndex("template_builtin_slug_uidx")
      .on(t.slug)
      .where(sql`${t.organizationId} IS NULL AND ${t.deletedAt} IS NULL`),
    index("template_visibility_idx").on(t.visibility),
    check(
      "template_visibility_check",
      sql`${t.visibility} IN ('private', 'public')`,
    ),
  ],
);

export type TemplateRow = typeof template.$inferSelect;
export type TemplateInsert = typeof template.$inferInsert;
