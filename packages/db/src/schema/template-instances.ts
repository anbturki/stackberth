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
import { templateVersion } from "./template-versions";
import { template } from "./templates";

// Cross-org install: template_id may reference a public template owned by another org.
export const templateInstance = pgTable(
  "template_instance",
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
    templateId: text("template_id")
      .notNull()
      .references(() => template.id),
    templateVersionId: text("template_version_id")
      .notNull()
      .references(() => templateVersion.id),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    overrides: jsonb("overrides").notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("pending"),
    statusMessage: text("status_message"),
    attachToAllServices: boolean("attach_to_all_services")
      .notNull()
      .default(false),
    attachTargets: jsonb("attach_targets").notNull().default(sql`'[]'::jsonb`),
    injectedEnv: jsonb("injected_env").notNull().default(sql`'[]'::jsonb`),
    deletedAt: timestamp("deleted_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("template_instance_project_env_slug_uidx")
      .on(t.projectId, t.environmentId, t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
    index("template_instance_project_idx").on(t.projectId),
    index("template_instance_template_idx").on(t.templateId),
    index("template_instance_org_idx").on(t.organizationId),
    check(
      "template_instance_status_check",
      sql`${t.status} IN ('pending', 'applying', 'healthy', 'failed')`,
    ),
  ],
);

export type TemplateInstanceRow = typeof templateInstance.$inferSelect;
export type TemplateInstanceInsert = typeof templateInstance.$inferInsert;
