import { membersRepository } from "@aliturki/stackberth-db";

export type WorkspaceSummary = {
  organizationId: string;
  name: string;
  slug: string;
  active: boolean;
};

export const workspacesService = {
  // The caller's workspaces within the host tenant, with the one they are
  // currently acting as flagged. `activeOrgId` is the macro-resolved org (the
  // host-tenant-valid one), not the raw session preference, so `active` always
  // marks a workspace present in the returned list.
  async listForUser(
    userId: string,
    hostTenantId: string,
    activeOrgId: string,
  ): Promise<WorkspaceSummary[]> {
    const rows = await membersRepository.findWorkspacesForUserInTenant(
      userId,
      hostTenantId,
    );
    return rows.map((row) => ({
      ...row,
      active: row.organizationId === activeOrgId,
    }));
  },
};
