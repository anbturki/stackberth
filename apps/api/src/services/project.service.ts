import { SLEEP_SCHEDULE } from "@aliturki/stackberth-common/constants";
import {
  type CreateEnvironmentInput,
  type CreateProjectInput,
  deriveProjectSlug,
  type OrgId,
  PRODUCTION_ENV_SLUG,
  RESERVED_PROJECT_SLUGS,
  type UpdateEnvironmentInput,
  type UpdateProjectInput,
} from "@aliturki/stackberth-common/schemas";
import {
  type EnvironmentRow,
  environmentsRepository,
  type ProjectRow,
  projectsRepository,
} from "@aliturki/stackberth-db";
import { isUniqueViolation } from "../lib/db-errors";
import { BadRequestError, ConflictError, NotFoundError } from "../lib/errors";

const SLUG_RETRY_ATTEMPTS = 50;

function withSuffix(base: string, n: number): string {
  const suffix = `-${n}`;
  const maxBaseLen = 32 - suffix.length;
  return `${base.slice(0, maxBaseLen).replace(/-+$/g, "")}${suffix}`;
}

export const projectService = {
  async create(
    orgId: OrgId,
    userId: string,
    input: CreateProjectInput,
  ): Promise<{ project: ProjectRow; environments: EnvironmentRow[] }> {
    const base = deriveProjectSlug(input.displayName);
    let project: ProjectRow | null = null;
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < SLUG_RETRY_ATTEMPTS; attempt++) {
      const candidate = attempt === 0 ? base : withSuffix(base, attempt + 1);
      if (RESERVED_PROJECT_SLUGS.has(candidate)) continue;
      try {
        project = await projectsRepository.create({
          organizationId: orgId,
          slug: candidate,
          displayName: input.displayName,
          createdBy: userId,
        });
        break;
      } catch (err) {
        if (!isUniqueViolation(err, "project_org_slug_uidx")) throw err;
        lastErr = err;
      }
    }
    if (!project) {
      console.warn(
        "[project.create] slug retry exhausted",
        lastErr instanceof Error ? lastErr.message : String(lastErr),
      );
      throw new ConflictError(
        `Could not find a free slug for "${input.displayName}" after ${SLUG_RETRY_ATTEMPTS} attempts`,
        "project.slug_exhausted",
      );
    }

    const productionEnv = await environmentsRepository.create({
      projectId: project.id,
      slug: PRODUCTION_ENV_SLUG,
      displayName: "Production",
      isProduction: true,
    });

    return { project, environments: [productionEnv] };
  },

  async getById(
    orgId: OrgId,
    id: string,
  ): Promise<{ project: ProjectRow; environments: EnvironmentRow[] }> {
    const row = await projectsRepository.getById(id, orgId);
    if (!row) throw new NotFoundError("Project");
    const environments = await environmentsRepository.listByProject(row.id);
    return { project: row, environments };
  },

  async getBySlug(
    orgId: OrgId,
    slug: string,
  ): Promise<{ project: ProjectRow; environments: EnvironmentRow[] }> {
    const row = await projectsRepository.getBySlug(slug, orgId);
    if (!row) throw new NotFoundError("Project");
    const environments = await environmentsRepository.listByProject(row.id);
    return { project: row, environments };
  },

  list(orgId: OrgId, opts: { deleted?: boolean } = {}): Promise<ProjectRow[]> {
    return opts.deleted
      ? projectsRepository.listDeleted(orgId)
      : projectsRepository.list(orgId);
  },

  async update(
    orgId: OrgId,
    id: string,
    patch: UpdateProjectInput,
  ): Promise<ProjectRow> {
    if (Object.keys(patch).length === 0) {
      const existing = await projectsRepository.getById(id, orgId);
      if (!existing) throw new NotFoundError("Project");
      return existing;
    }
    const row = await projectsRepository.update(id, orgId, patch);
    if (!row) throw new NotFoundError("Project");
    return row;
  },

  async softDelete(orgId: OrgId, id: string): Promise<ProjectRow> {
    const row = await projectsRepository.softDelete(id, orgId);
    if (!row) throw new NotFoundError("Project");
    return row;
  },

  async restore(orgId: OrgId, id: string): Promise<ProjectRow> {
    const row = await projectsRepository.restore(id, orgId);
    if (!row) throw new NotFoundError("Project");
    return row;
  },

  async listEnvironments(
    orgId: OrgId,
    projectId: string,
  ): Promise<EnvironmentRow[]> {
    const project = await projectsRepository.getById(projectId, orgId);
    if (!project) throw new NotFoundError("Project");
    return environmentsRepository.listByProject(project.id);
  },

  async createEnvironment(
    orgId: OrgId,
    projectId: string,
    input: CreateEnvironmentInput,
  ): Promise<EnvironmentRow> {
    const project = await projectsRepository.getById(projectId, orgId);
    if (!project) throw new NotFoundError("Project");
    try {
      return await environmentsRepository.create({
        projectId: project.id,
        slug: input.slug,
        displayName: input.displayName,
        isProduction: false,
      });
    } catch (err) {
      if (isUniqueViolation(err, "environment_project_slug_uidx")) {
        throw new ConflictError(
          `environment "${input.slug}" already exists in this project`,
          "environment.slug_taken",
        );
      }
      throw err;
    }
  },

  async updateEnvironment(
    orgId: OrgId,
    projectId: string,
    envId: string,
    patch: UpdateEnvironmentInput,
  ): Promise<EnvironmentRow> {
    const project = await projectsRepository.getById(projectId, orgId);
    if (!project) throw new NotFoundError("Project");
    const existing = await environmentsRepository.getById(envId);
    if (!existing || existing.projectId !== project.id) {
      throw new NotFoundError("Environment");
    }
    // Production must never sleep on a schedule (a scheduled shutdown of prod
    // would be an outage). The DB CHECK backstops this; the guard gives a
    // clean error. Only fires when the patch actually sets a sleeping value.
    if (
      existing.isProduction &&
      patch.sleepSchedule !== undefined &&
      patch.sleepSchedule !== SLEEP_SCHEDULE.off
    ) {
      throw new BadRequestError(
        "Production environments can't be put on a sleep schedule",
        "environment.no_prod_sleep",
      );
    }
    try {
      const row = await environmentsRepository.update(envId, patch);
      if (!row) throw new NotFoundError("Environment");
      return row;
    } catch (err) {
      if (isUniqueViolation(err, "environment_project_slug_uidx")) {
        throw new ConflictError(
          `environment slug already taken in this project`,
          "environment.slug_taken",
        );
      }
      throw err;
    }
  },

  async deleteEnvironment(
    orgId: OrgId,
    projectId: string,
    envId: string,
  ): Promise<void> {
    const project = await projectsRepository.getById(projectId, orgId);
    if (!project) throw new NotFoundError("Project");
    const existing = await environmentsRepository.getById(envId);
    if (!existing || existing.projectId !== project.id) {
      throw new NotFoundError("Environment");
    }
    if (existing.isProduction) {
      throw new BadRequestError(
        "production environment cannot be deleted",
        "environment.cannot_delete_production",
      );
    }
    const deps = await environmentsRepository.countDependents(envId);
    const total =
      deps.envVars +
      deps.deploys +
      deps.builds +
      deps.managedServices +
      deps.templateInstances;
    if (total > 0) {
      throw new ConflictError(
        `environment is in use (${deps.envVars} env vars, ${deps.deploys} deploys, ${deps.builds} builds, ${deps.managedServices} managed services, ${deps.templateInstances} template instances). Remove dependents before deleting.`,
        "environment.in_use",
      );
    }
    await environmentsRepository.delete(envId);
  },
};
