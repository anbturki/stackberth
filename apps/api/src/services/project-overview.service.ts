import type { OrgId } from "@aliturki/stackberth-common/schemas";
import {
  type EnvironmentRow,
  type ManagedServiceRow,
  managedServicesRepository,
  organizationsRepository,
  type ProjectRow,
  servicesRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";
import { projectService } from "./project.service";
import { type ServiceSummary, serviceService } from "./service.service";

export type ProjectOverview = {
  project: ProjectRow;
  environments: EnvironmentRow[];
  services: ServiceSummary[];
  databases: ManagedServiceRow[];
};

// A project dashboard in one read: the project + its environments + every
// service (enriched with public URL + runtime) + its managed services. Fully
// org-scoped - projectService.getById throws NotFound for another org's id, and
// every repository call carries orgId. Managed-service rows are returned raw;
// the MCP tool maps them through the presentation view before returning.
export async function getProjectOverview(
  orgId: OrgId,
  projectId: string,
): Promise<ProjectOverview> {
  const { project, environments } = await projectService.getById(
    orgId,
    projectId,
  );
  const [services, databases, org] = await Promise.all([
    servicesRepository.listByProject(project.id, orgId),
    managedServicesRepository.listByProject(project.id, orgId),
    organizationsRepository.getById(orgId),
  ]);
  const tenant = org ? await tenantsRepository.getById(org.tenantId) : null;
  const enrichedServices = await Promise.all(
    services.map((s) => serviceService.summarize(orgId, s, tenant)),
  );
  return { project, environments, services: enrichedServices, databases };
}
