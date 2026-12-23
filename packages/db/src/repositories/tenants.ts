import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "../client";
import { type TenantInsert, type TenantRow, tenant } from "../schema/tenants";

export type { TenantRow };

export type CreateTenantRow = Pick<
  TenantInsert,
  // id is optional (schema $defaultFn generates a cuid2); callers that need a
  // fixed id - the platform tenant at PLATFORM_TENANT_ID - pass it explicitly.
  | "id"
  | "slug"
  | "displayName"
  | "logoUrl"
  | "primaryColor"
  | "secondaryColor"
  | "customDomain"
  | "subdomain"
  | "hostClusterId"
  | "whiteLabel"
  | "allowSelfServeSignup"
>;

export type UpdateTenantPatch = Partial<
  Pick<
    TenantInsert,
    | "displayName"
    | "logoUrl"
    | "primaryColor"
    | "secondaryColor"
    | "customDomain"
    | "subdomain"
    | "hostClusterId"
    | "whiteLabel"
    | "allowSelfServeSignup"
  >
>;

export const tenantsRepository = {
  async create(input: CreateTenantRow): Promise<TenantRow> {
    const db = getDb();
    const [row] = await db.insert(tenant).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  async getById(id: string): Promise<TenantRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(tenant)
      .where(and(eq(tenant.id, id), isNull(tenant.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async getBySlug(slug: string): Promise<TenantRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(tenant)
      .where(and(eq(tenant.slug, slug), isNull(tenant.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async getByCustomDomain(domain: string): Promise<TenantRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(tenant)
      .where(and(eq(tenant.customDomain, domain), isNull(tenant.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async getBySubdomain(subdomain: string): Promise<TenantRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(tenant)
      .where(and(eq(tenant.subdomain, subdomain), isNull(tenant.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async listAll(): Promise<TenantRow[]> {
    const db = getDb();
    return db.select().from(tenant).where(isNull(tenant.deletedAt));
  },

  async listCustomDomains(): Promise<string[]> {
    const db = getDb();
    const rows = await db
      .select({ customDomain: tenant.customDomain })
      .from(tenant)
      .where(and(isNull(tenant.deletedAt), isNotNull(tenant.customDomain)));
    return rows.map((r) => r.customDomain).filter((d): d is string => !!d);
  },

  async update(
    id: string,
    patch: UpdateTenantPatch,
  ): Promise<TenantRow | null> {
    const db = getDb();
    const [row] = await db
      .update(tenant)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(tenant.id, id), isNull(tenant.deletedAt)))
      .returning();
    return row ?? null;
  },

  async softDelete(id: string): Promise<boolean> {
    const db = getDb();
    const [row] = await db
      .update(tenant)
      .set({ deletedAt: new Date() })
      .where(and(eq(tenant.id, id), isNull(tenant.deletedAt)))
      .returning({ id: tenant.id });
    return !!row;
  },

  // Server-managed CF columns. Filtered on `deletedAt IS NULL` so a sync that
  // races with a soft-delete cannot revive the row's CF columns on a tombstone.
  // Returns false when 0 rows matched (the row was soft-deleted between the
  // caller's read and this write) so the caller can compensate the CF resource
  // it may have just created.
  async setCustomHostnameState(
    id: string,
    state: { cfHostnameId: string | null; customDomainStatus: string | null },
  ): Promise<boolean> {
    const db = getDb();
    const [row] = await db
      .update(tenant)
      .set({ ...state, updatedAt: new Date() })
      .where(and(eq(tenant.id, id), isNull(tenant.deletedAt)))
      .returning({ id: tenant.id });
    return !!row;
  },

  // Sibling of setCustomHostnameState for the platform-issued subdomain DNS
  // record. Same soft-delete guard so a sync racing a soft-delete cannot
  // resurrect CF state on a tombstone.
  async setDnsRecordState(
    id: string,
    state: { cfDnsRecordId: string | null },
  ): Promise<boolean> {
    const db = getDb();
    const [row] = await db
      .update(tenant)
      .set({ ...state, updatedAt: new Date() })
      .where(and(eq(tenant.id, id), isNull(tenant.deletedAt)))
      .returning({ id: tenant.id });
    return !!row;
  },
};
