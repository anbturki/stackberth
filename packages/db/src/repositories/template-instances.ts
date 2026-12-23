import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "../client";
import {
  type TemplateInstanceInsert,
  type TemplateInstanceRow,
  templateInstance,
} from "../schema/template-instances";

export type { TemplateInstanceRow };

export type CreateTemplateInstanceRow = Pick<
  TemplateInstanceInsert,
  | "organizationId"
  | "projectId"
  | "environmentId"
  | "templateId"
  | "templateVersionId"
  | "slug"
  | "displayName"
  | "overrides"
  | "attachToAllServices"
  | "attachTargets"
>;

export type UpdateTemplateInstancePatch = Partial<
  Pick<
    TemplateInstanceInsert,
    | "displayName"
    | "overrides"
    | "templateVersionId"
    | "status"
    | "statusMessage"
    | "attachToAllServices"
    | "attachTargets"
    | "injectedEnv"
  >
>;

export const templateInstancesRepository = {
  async create(input: CreateTemplateInstanceRow): Promise<TemplateInstanceRow> {
    const db = getDb();
    const [row] = await db.insert(templateInstance).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  async getById(id: string, orgId: OrgId): Promise<TemplateInstanceRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(templateInstance)
      .where(
        and(
          eq(templateInstance.id, id),
          eq(templateInstance.organizationId, orgId),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  // Background-listener path (status informer); skips org scope because
  // the row id is the only key the watcher has. Never call from a route.
  async findAnyById(id: string): Promise<TemplateInstanceRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(templateInstance)
      .where(eq(templateInstance.id, id))
      .limit(1);
    return row ?? null;
  },

  async listByProject(
    projectId: string,
    orgId: OrgId,
    opts: { includeArchived?: boolean } = {},
  ): Promise<TemplateInstanceRow[]> {
    const db = getDb();
    const conds = [
      eq(templateInstance.projectId, projectId),
      eq(templateInstance.organizationId, orgId),
    ];
    if (!opts.includeArchived) conds.push(isNull(templateInstance.deletedAt));
    return db
      .select()
      .from(templateInstance)
      .where(and(...conds))
      .orderBy(desc(templateInstance.createdAt));
  },

  async update(
    id: string,
    orgId: OrgId,
    patch: UpdateTemplateInstancePatch,
  ): Promise<TemplateInstanceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(templateInstance)
      .set(patch)
      .where(
        and(
          eq(templateInstance.id, id),
          eq(templateInstance.organizationId, orgId),
        ),
      )
      .returning();
    return row ?? null;
  },

  // Informer write path (no org scope).
  async updateStatus(
    id: string,
    patch: { status: string; statusMessage?: string | null },
  ): Promise<TemplateInstanceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(templateInstance)
      .set(patch)
      .where(eq(templateInstance.id, id))
      .returning();
    return row ?? null;
  },

  async softDelete(
    id: string,
    orgId: OrgId,
  ): Promise<TemplateInstanceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(templateInstance)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(templateInstance.id, id),
          eq(templateInstance.organizationId, orgId),
          isNull(templateInstance.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },
};
