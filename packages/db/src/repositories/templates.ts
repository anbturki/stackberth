import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { getDb } from "../client";
import {
  type TemplateInsert,
  type TemplateRow,
  template,
} from "../schema/templates";

export type { TemplateRow };

export type CreateTemplateRow = Pick<
  TemplateInsert,
  | "organizationId"
  | "slug"
  | "displayName"
  | "description"
  | "category"
  | "icon"
  | "visibility"
  | "createdBy"
>;

export type UpdateTemplatePatch = Partial<
  Pick<
    TemplateInsert,
    "displayName" | "description" | "category" | "icon" | "visibility"
  >
>;

export const templatesRepository = {
  async create(input: CreateTemplateRow): Promise<TemplateRow> {
    const db = getDb();
    const [row] = await db.insert(template).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  // Read access for any consumer in `orgId`: their own rows + every
  // public row from any org + every builtin (organization_id IS NULL).
  // The OR-clause is load-bearing for cross-org installs - tightening
  // it to strict ownership breaks the install-from-public-catalog flow.
  async getById(id: string, orgId: OrgId): Promise<TemplateRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(template)
      .where(
        and(
          eq(template.id, id),
          isNull(template.deletedAt),
          or(
            eq(template.organizationId, orgId),
            eq(template.visibility, "public"),
            isNull(template.organizationId),
          ),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  // Write paths use strict ownership; builtins (organization_id IS NULL) are unreachable here by design.
  async getOwnedById(id: string, orgId: OrgId): Promise<TemplateRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(template)
      .where(
        and(
          eq(template.id, id),
          eq(template.organizationId, orgId),
          isNull(template.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async listVisibleToOrg(orgId: OrgId): Promise<TemplateRow[]> {
    const db = getDb();
    return db
      .select()
      .from(template)
      .where(
        and(
          isNull(template.deletedAt),
          or(
            eq(template.organizationId, orgId),
            eq(template.visibility, "public"),
            isNull(template.organizationId),
          ),
        ),
      )
      .orderBy(asc(template.displayName));
  },

  async update(
    id: string,
    orgId: OrgId,
    patch: UpdateTemplatePatch,
  ): Promise<TemplateRow | null> {
    const db = getDb();
    const [row] = await db
      .update(template)
      .set(patch)
      .where(
        and(
          eq(template.id, id),
          eq(template.organizationId, orgId),
          isNull(template.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },

  async softDelete(id: string, orgId: OrgId): Promise<TemplateRow | null> {
    const db = getDb();
    const [row] = await db
      .update(template)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(template.id, id),
          eq(template.organizationId, orgId),
          isNull(template.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },
};
