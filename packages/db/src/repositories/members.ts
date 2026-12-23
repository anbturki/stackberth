// Read-only wrapper over the Better Auth member table. Owned by @aliturki/stackberth-auth;
// writes stay inside Better Auth. Used to resolve which org a user acts under
// on a given tenant host - the single source for host-scoped org selection.

import { and, eq } from "drizzle-orm";
import { getDb } from "../client";
import { member, organization } from "../schema/auth";

export type MembershipRow = {
  organizationId: string;
  orgTenantId: string;
};

export type WorkspaceRow = {
  organizationId: string;
  name: string;
  slug: string;
};

export const membersRepository = {
  async findOrgsForUser(userId: string): Promise<WorkspaceRow[]> {
    const db = getDb();
    return db
      .select({
        organizationId: member.organizationId,
        name: organization.name,
        slug: organization.slug,
      })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(eq(member.userId, userId))
      .orderBy(organization.name);
  },

  // Orgs the user belongs to whose organization.tenantId == tenantId. At most
  // one per tenant under the personal-org model, but returns all for the pure
  // selector to decide (and to stay correct if that ever widens).
  async findOrgsForUserInTenant(
    userId: string,
    tenantId: string,
  ): Promise<MembershipRow[]> {
    const db = getDb();
    return db
      .select({
        organizationId: member.organizationId,
        orgTenantId: organization.tenantId,
      })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(
        and(eq(member.userId, userId), eq(organization.tenantId, tenantId)),
      );
  },

  // Workspaces (org name + slug) the user belongs to within one tenant. Powers
  // the web workspace switcher, which must never show cross-tenant orgs - the
  // tenantId filter is the same structural isolation the auth macro enforces.
  async findWorkspacesForUserInTenant(
    userId: string,
    tenantId: string,
  ): Promise<WorkspaceRow[]> {
    const db = getDb();
    return db
      .select({
        organizationId: member.organizationId,
        name: organization.name,
        slug: organization.slug,
      })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(
        and(eq(member.userId, userId), eq(organization.tenantId, tenantId)),
      )
      .orderBy(organization.name);
  },

  async isMember(userId: string, organizationId: string): Promise<boolean> {
    const db = getDb();
    const [row] = await db
      .select({ id: member.id })
      .from(member)
      .where(
        and(
          eq(member.userId, userId),
          eq(member.organizationId, organizationId),
        ),
      )
      .limit(1);
    return row !== undefined;
  },
};
