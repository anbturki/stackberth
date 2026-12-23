// Read-only thin wrapper over the Better Auth organization table. Owned
// by @aliturki/stackberth-auth; we only read slug/name here for use in URL + chart
// values construction. Writes stay inside Better Auth.

import { eq } from "drizzle-orm";
import { getDb } from "../client";
import { organization } from "../schema/auth";

export type OrganizationRow = {
  id: string;
  slug: string;
  name: string;
  tenantId: string;
};

const columns = {
  id: organization.id,
  slug: organization.slug,
  name: organization.name,
  tenantId: organization.tenantId,
};

export const organizationsRepository = {
  async getById(id: string): Promise<OrganizationRow | null> {
    const db = getDb();
    const [row] = await db
      .select(columns)
      .from(organization)
      .where(eq(organization.id, id))
      .limit(1);
    return row ?? null;
  },

  async listByTenant(tenantId: string): Promise<OrganizationRow[]> {
    const db = getDb();
    return db
      .select(columns)
      .from(organization)
      .where(eq(organization.tenantId, tenantId));
  },
};
