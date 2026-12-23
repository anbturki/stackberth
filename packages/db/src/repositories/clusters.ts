// Org-scoped repository for cluster rows. Routes consume the intent layer,
// which consumes this; nothing else touches `db` for cluster rows directly.

import type {
  ClusterTier,
  OrgId,
  ResourceOverrides,
} from "@aliturki/stackberth-common/schemas";
import { and, eq } from "drizzle-orm";
import { getDb } from "../client";
import {
  type ClusterRow,
  cluster,
  type NewClusterRow,
} from "../schema/clusters";

export type CreateClusterInput = Omit<
  NewClusterRow,
  "id" | "createdAt" | "readyAt"
>;

export type UpdateClusterStatusInput = Partial<
  Pick<
    ClusterRow,
    | "status"
    | "statusMessage"
    | "kubeconfigSecretRef"
    | "securityTemplateRevision"
    | "readyAt"
  >
>;

export const clustersRepository = {
  async create(input: CreateClusterInput): Promise<ClusterRow> {
    const db = getDb();
    const [row] = await db.insert(cluster).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  async getById(id: string, orgId: OrgId): Promise<ClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(cluster)
      .where(and(eq(cluster.id, id), eq(cluster.organizationId, orgId)))
      .limit(1);
    return row ?? null;
  },

  async getBySlug(slug: string, orgId: OrgId): Promise<ClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(cluster)
      .where(and(eq(cluster.slug, slug), eq(cluster.organizationId, orgId)))
      .limit(1);
    return row ?? null;
  },

  async listByOrg(orgId: OrgId): Promise<ClusterRow[]> {
    const db = getDb();
    return db.select().from(cluster).where(eq(cluster.organizationId, orgId));
  },

  async updateStatus(
    id: string,
    orgId: OrgId,
    patch: UpdateClusterStatusInput,
  ): Promise<ClusterRow | null> {
    const db = getDb();
    // Drizzle's mapUpdateSet throws "No values to set" on an empty .set({}).
    // Callers in cluster.service spread two conditional patches together
    // (status-changed and ready-now) and can end up with neither - return
    // the current row in that case.
    if (Object.keys(patch).length === 0) {
      return this.getById(id, orgId);
    }
    const [row] = await db
      .update(cluster)
      .set(patch)
      .where(and(eq(cluster.id, id), eq(cluster.organizationId, orgId)))
      .returning();
    return row ?? null;
  },

  async updateTier(
    id: string,
    orgId: OrgId,
    tier: ClusterTier,
  ): Promise<ClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .update(cluster)
      .set({ tier })
      .where(and(eq(cluster.id, id), eq(cluster.organizationId, orgId)))
      .returning();
    return row ?? null;
  },

  // Admin-only: not org-scoped. The route layer enforces platform-admin.
  async updateResourceOverrides(
    id: string,
    overrides: ResourceOverrides | null,
  ): Promise<ClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .update(cluster)
      .set({ resourceOverrides: overrides })
      .where(eq(cluster.id, id))
      .returning();
    return row ?? null;
  },

  // Admin-only: cross-org listing. Routes guard with the admin macro.
  async listAll(): Promise<ClusterRow[]> {
    const db = getDb();
    return db.select().from(cluster);
  },

  // Admin-only: cross-org lookup. Routes guard with the admin macro.
  async getByIdUnscoped(id: string): Promise<ClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(cluster)
      .where(eq(cluster.id, id))
      .limit(1);
    return row ?? null;
  },

  async deleteById(id: string, orgId: OrgId): Promise<void> {
    const db = getDb();
    await db
      .delete(cluster)
      .where(and(eq(cluster.id, id), eq(cluster.organizationId, orgId)));
  },
};
