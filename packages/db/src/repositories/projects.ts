// Org-scoped project repository. Routes consume via project.service;
// nothing else touches db for project rows directly.

import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "../client";
import {
  type ProjectInsert,
  type ProjectRow,
  project,
} from "../schema/projects";

export type { ProjectRow };

export type CreateProjectRow = Pick<
  ProjectInsert,
  | "organizationId"
  | "slug"
  | "displayName"
  | "clusterId"
  | "networkPolicyPosture"
  | "createdBy"
>;

export type UpdateProjectPatch = Partial<
  Pick<ProjectInsert, "displayName" | "networkPolicyPosture">
>;

export const projectsRepository = {
  async create(input: CreateProjectRow): Promise<ProjectRow> {
    const db = getDb();
    const [row] = await db.insert(project).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  // Reads hide soft-deleted rows. Audit access goes via raw DB only.
  async getById(id: string, orgId: OrgId): Promise<ProjectRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(project)
      .where(
        and(
          eq(project.id, id),
          eq(project.organizationId, orgId),
          isNull(project.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async getBySlug(slug: string, orgId: OrgId): Promise<ProjectRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(project)
      .where(
        and(
          eq(project.slug, slug),
          eq(project.organizationId, orgId),
          isNull(project.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  // Tenant-facing list: soft-deleted rows are NEVER returned. Audit
  // access goes through raw DB (no helper here on purpose so a future
  // caller can't accidentally surface deleted rows to a tenant).
  async list(orgId: OrgId): Promise<ProjectRow[]> {
    const db = getDb();
    return db
      .select()
      .from(project)
      .where(and(eq(project.organizationId, orgId), isNull(project.deletedAt)))
      .orderBy(desc(project.createdAt));
  },

  // Tenant-facing list of soft-deleted rows only. Used by the "Deleted"
  // view on /projects so users can restore. Separate from `list` so the
  // active path can't accidentally show deleted rows.
  async listDeleted(orgId: OrgId): Promise<ProjectRow[]> {
    const db = getDb();
    return db
      .select()
      .from(project)
      .where(
        and(eq(project.organizationId, orgId), isNotNull(project.deletedAt)),
      )
      .orderBy(desc(project.createdAt));
  },

  async update(
    id: string,
    orgId: OrgId,
    patch: UpdateProjectPatch,
  ): Promise<ProjectRow | null> {
    const db = getDb();
    const [row] = await db
      .update(project)
      .set(patch)
      .where(and(eq(project.id, id), eq(project.organizationId, orgId)))
      .returning();
    return row ?? null;
  },

  async softDelete(id: string, orgId: OrgId): Promise<ProjectRow | null> {
    const db = getDb();
    const [row] = await db
      .update(project)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(project.id, id),
          eq(project.organizationId, orgId),
          isNull(project.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },

  // Physical delete. FK cascades clear environments, services, deploys,
  // build jobs, env vars, and deploy tokens in one shot. Cluster-side
  // teardown (synthesized K8s objects) is the caller's responsibility and
  // must run BEFORE this so no orphan workloads survive with no DB row.
  async hardDelete(id: string, orgId: OrgId): Promise<ProjectRow | null> {
    const db = getDb();
    const [row] = await db
      .delete(project)
      .where(and(eq(project.id, id), eq(project.organizationId, orgId)))
      .returning();
    return row ?? null;
  },

  // Clear deletedAt. Only matches rows that ARE deleted, so a double-restore
  // is a no-op (returns null).
  async restore(id: string, orgId: OrgId): Promise<ProjectRow | null> {
    const db = getDb();
    const [row] = await db
      .update(project)
      .set({ deletedAt: null })
      .where(
        and(
          eq(project.id, id),
          eq(project.organizationId, orgId),
          isNotNull(project.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },
};
