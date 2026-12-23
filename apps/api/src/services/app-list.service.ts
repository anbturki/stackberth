import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { NETWORK_SCOPES } from "@aliturki/stackberth-common/schemas";
import {
  buildJobsRepository,
  organizationsRepository,
  projectsRepository,
  type ServiceRow,
  serviceDeploysRepository,
  servicesRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";
import { serializeService } from "../lib/serialize";
import { buildIngressHost } from "./service-deploy.service";
import { rollupRuntime } from "./service-runtime.service";

// The Apps list is resource-centric: one row per service across the org, each
// enriched with visibility, public URL, source, and a DB-derived runtime
// rollup (latest deploy + build, no per-app cluster call). The owning project
// is attached as a compact chip so users see the grouping without the project
// being a first-class row. Projects with zero services simply don't appear.
async function enrichService(
  service: ServiceRow,
  orgId: OrgId,
  project: { slug: string; displayName: string },
  tenant: { id: string; slug: string } | null,
) {
  const base = serializeService(service);
  const [latestDeploy, recentBuilds] = await Promise.all([
    serviceDeploysRepository.latestForService(service.id, orgId),
    buildJobsRepository.listByService(service.id, orgId, { limit: 1 }),
  ]);
  const runtime = rollupRuntime({
    pod: null,
    deploy: latestDeploy,
    build: recentBuilds[0] ?? null,
  });
  const hostname =
    service.networkScope === NETWORK_SCOPES.PUBLIC && tenant
      ? buildIngressHost(service.slug, tenant)
      : null;
  return {
    ...base,
    projectSlug: project.slug,
    projectDisplayName: project.displayName,
    hostname,
    runtime,
  };
}

export const appListService = {
  async list(orgId: OrgId, opts: { deleted?: boolean } = {}) {
    // Archived-view rows can reference soft-deleted projects, so include those
    // too when resolving the chip label.
    const [services, activeProjects, deletedProjects, org] = await Promise.all([
      servicesRepository.listByOrg(orgId, { includeArchived: opts.deleted }),
      projectsRepository.list(orgId),
      opts.deleted
        ? projectsRepository.listDeleted(orgId)
        : Promise.resolve([]),
      organizationsRepository.getById(orgId),
    ]);
    const projects = [...activeProjects, ...deletedProjects];
    const tenant = org ? await tenantsRepository.getById(org.tenantId) : null;
    const projectById = new Map(projects.map((p) => [p.id, p]));
    const rows = await Promise.all(
      services.map((s) => {
        const project = projectById.get(s.projectId);
        return enrichService(
          s,
          orgId,
          {
            slug: project?.slug ?? "",
            displayName: project?.displayName ?? "",
          },
          tenant,
        );
      }),
    );
    return rows;
  },
};
