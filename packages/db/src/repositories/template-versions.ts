import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "../client";
import {
  type TemplateVersionInsert,
  type TemplateVersionRow,
  templateVersion,
} from "../schema/template-versions";

export type { TemplateVersionRow };

export type CreateTemplateVersionRow = Pick<
  TemplateVersionInsert,
  "templateId" | "version" | "spec"
>;

export const templateVersionsRepository = {
  async create(input: CreateTemplateVersionRow): Promise<TemplateVersionRow> {
    const db = getDb();
    const [row] = await db.insert(templateVersion).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  // Cross-org reads are allowed: the parent template's visibility is
  // checked at the route layer via templatesRepository.getById before
  // we resolve a version.
  async getById(id: string): Promise<TemplateVersionRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(templateVersion)
      .where(eq(templateVersion.id, id))
      .limit(1);
    return row ?? null;
  },

  async getByTemplateIdAndVersion(
    templateId: string,
    version: string,
  ): Promise<TemplateVersionRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(templateVersion)
      .where(
        and(
          eq(templateVersion.templateId, templateId),
          eq(templateVersion.version, version),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async listByTemplateId(templateId: string): Promise<TemplateVersionRow[]> {
    const db = getDb();
    return db
      .select()
      .from(templateVersion)
      .where(
        and(
          eq(templateVersion.templateId, templateId),
          isNull(templateVersion.removedAt),
        ),
      )
      .orderBy(desc(templateVersion.publishedAt));
  },

  async markDeprecated(id: string): Promise<TemplateVersionRow | null> {
    const db = getDb();
    const [row] = await db
      .update(templateVersion)
      .set({ deprecatedAt: new Date() })
      .where(eq(templateVersion.id, id))
      .returning();
    return row ?? null;
  },

  async markRemoved(id: string): Promise<TemplateVersionRow | null> {
    const db = getDb();
    const [row] = await db
      .update(templateVersion)
      .set({ removedAt: new Date() })
      .where(eq(templateVersion.id, id))
      .returning();
    return row ?? null;
  },
};
