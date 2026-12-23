// Cross-org (platform-admin) read of deployment namespaces, derived from the
// desired-state DB: one row per (project, environment) - the host-cluster
// namespace each maps to. No cluster calls. Unscoped by design; guard at the
// route with the admin macro.

import { and, count, eq, isNull } from "drizzle-orm";
import { getDb } from "../client";
import { organization } from "../schema/auth";
import { environment } from "../schema/environments";
import { project } from "../schema/projects";
import { service } from "../schema/services";

export type AdminWorkloadRow = {
  orgId: string;
  orgSlug: string;
  orgName: string;
  tenantId: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  projectCreatedAt: Date;
  environmentId: string;
  envSlug: string;
  envName: string;
  serviceCount: number;
};

export const adminWorkloadsRepository = {
  async listNamespaces(): Promise<AdminWorkloadRow[]> {
    return getDb()
      .select({
        orgId: organization.id,
        orgSlug: organization.slug,
        orgName: organization.name,
        tenantId: organization.tenantId,
        projectId: project.id,
        projectSlug: project.slug,
        projectName: project.displayName,
        projectCreatedAt: project.createdAt,
        environmentId: environment.id,
        envSlug: environment.slug,
        envName: environment.displayName,
        serviceCount: count(service.id),
      })
      .from(environment)
      .innerJoin(project, eq(environment.projectId, project.id))
      .innerJoin(organization, eq(project.organizationId, organization.id))
      .leftJoin(
        service,
        and(eq(service.projectId, project.id), isNull(service.deletedAt)),
      )
      .where(isNull(project.deletedAt))
      .groupBy(organization.id, project.id, environment.id)
      .orderBy(organization.slug, project.slug, environment.slug);
  },
};
