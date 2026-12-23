import { adminWorkloadsRepository } from "@aliturki/stackberth-db";
import { hostNamespaceFor } from "./deploy-target/namespace";

export type AdminWorkload = {
  namespace: string;
  orgId: string;
  orgSlug: string;
  orgName: string;
  tenantId: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  environmentId: string;
  envSlug: string;
  envName: string;
  serviceCount: number;
  createdAt: string;
};

export const adminWorkloadsService = {
  async listNamespaces(): Promise<AdminWorkload[]> {
    const rows = await adminWorkloadsRepository.listNamespaces();
    return rows.map((r) => ({
      namespace: hostNamespaceFor(r.orgSlug, r.projectSlug, r.envSlug),
      orgId: r.orgId,
      orgSlug: r.orgSlug,
      orgName: r.orgName,
      tenantId: r.tenantId,
      projectId: r.projectId,
      projectSlug: r.projectSlug,
      projectName: r.projectName,
      environmentId: r.environmentId,
      envSlug: r.envSlug,
      envName: r.envName,
      serviceCount: r.serviceCount,
      createdAt: r.projectCreatedAt.toISOString(),
    }));
  },
};
