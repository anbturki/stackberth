import type {
  OrgId,
  PasswordRotationState,
  PasswordRotationStateName,
} from "@aliturki/stackberth-common/schemas";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "../client";
import {
  type ManagedServiceInsert,
  type ManagedServiceRow,
  managedService,
} from "../schema/managed-services";

export type { ManagedServiceRow };

export type CreateManagedServiceRow = Pick<
  ManagedServiceInsert,
  | "organizationId"
  | "projectId"
  | "environmentId"
  | "kind"
  | "slug"
  | "displayName"
  | "spec"
  | "networkScope"
  | "envVarKey"
  | "attachToAllServices"
  | "attachServiceIds"
>;

export type UpdateManagedServicePatch = Partial<
  Pick<
    ManagedServiceInsert,
    | "status"
    | "statusMessage"
    | "spec"
    | "networkScope"
    | "envVarKey"
    | "displayName"
    | "attachToAllServices"
    | "attachServiceIds"
  >
>;

export const managedServicesRepository = {
  async create(input: CreateManagedServiceRow): Promise<ManagedServiceRow> {
    const db = getDb();
    const [row] = await db.insert(managedService).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  async getById(id: string, orgId: OrgId): Promise<ManagedServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(managedService)
      .where(
        and(
          eq(managedService.id, id),
          eq(managedService.organizationId, orgId),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async getByProjectIdAndSlug(
    projectId: string,
    slug: string,
    orgId: OrgId,
  ): Promise<ManagedServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(managedService)
      .where(
        and(
          eq(managedService.projectId, projectId),
          eq(managedService.slug, slug),
          eq(managedService.organizationId, orgId),
          isNull(managedService.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  // Cross-org single-row read for background listeners (status informer
  // promotion writes, etc.). Use only from background listeners, never
  // from a route handler.
  async findAnyById(id: string): Promise<ManagedServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(managedService)
      .where(eq(managedService.id, id))
      .limit(1);
    return row ?? null;
  },

  async listByProject(
    projectId: string,
    orgId: OrgId,
    opts: { includeArchived?: boolean } = {},
  ): Promise<ManagedServiceRow[]> {
    const db = getDb();
    const conds = [
      eq(managedService.projectId, projectId),
      eq(managedService.organizationId, orgId),
    ];
    if (!opts.includeArchived) conds.push(isNull(managedService.deletedAt));
    return db
      .select()
      .from(managedService)
      .where(and(...conds))
      .orderBy(desc(managedService.createdAt));
  },

  async listByOrg(orgId: OrgId): Promise<ManagedServiceRow[]> {
    const db = getDb();
    return db
      .select()
      .from(managedService)
      .where(
        and(
          eq(managedService.organizationId, orgId),
          isNull(managedService.deletedAt),
        ),
      )
      .orderBy(desc(managedService.createdAt));
  },

  // Background listener path: list every active managed service across
  // every org (status informer iterates these to attach watchers).
  async listAllActive(): Promise<ManagedServiceRow[]> {
    const db = getDb();
    return db
      .select()
      .from(managedService)
      .where(isNull(managedService.deletedAt));
  },

  // New-service hook: any HEALTHY managed-service in this project whose
  // attach policy is "all" should inject its env var into the new service.
  // Cross-org; the caller validates project ownership before invoking.
  async listAttachAllHealthyForProject(
    projectId: string,
  ): Promise<ManagedServiceRow[]> {
    const db = getDb();
    return db
      .select()
      .from(managedService)
      .where(
        and(
          eq(managedService.projectId, projectId),
          eq(managedService.status, "healthy"),
          eq(managedService.attachToAllServices, true),
          isNull(managedService.deletedAt),
        ),
      );
  },

  async update(
    id: string,
    orgId: OrgId,
    patch: UpdateManagedServicePatch,
  ): Promise<ManagedServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(managedService)
      .set(patch)
      .where(
        and(
          eq(managedService.id, id),
          eq(managedService.organizationId, orgId),
        ),
      )
      .returning();
    return row ?? null;
  },

  // Atomic state transition for the password-rotation guard. Returns
  // null when the row's current state does not match `expected` (caller
  // interprets that as a 409 from the idle->pending acquire, or a
  // hard internal error from a later transition since the lock was
  // already held).
  async transitionPasswordRotationState(
    id: string,
    orgId: OrgId,
    expected: PasswordRotationStateName,
    next: PasswordRotationState,
  ): Promise<ManagedServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(managedService)
      .set({ passwordRotation: next })
      .where(
        and(
          eq(managedService.id, id),
          eq(managedService.organizationId, orgId),
          isNull(managedService.deletedAt),
          sql`${managedService.passwordRotation}->>'state' = ${expected}`,
        ),
      )
      .returning();
    return row ?? null;
  },

  // Status-only update for the informer (no org-scope check; the informer
  // is a trusted background path and the row id is the only key it has).
  async updateStatus(
    id: string,
    patch: { status: string; statusMessage?: string | null },
  ): Promise<ManagedServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(managedService)
      .set(patch)
      .where(eq(managedService.id, id))
      .returning();
    return row ?? null;
  },

  async softDelete(
    id: string,
    orgId: OrgId,
  ): Promise<ManagedServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(managedService)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(managedService.id, id),
          eq(managedService.organizationId, orgId),
          isNull(managedService.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },
};
