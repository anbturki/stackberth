import {
  type CreateManagedServiceInput,
  MANAGED_SERVICE_KIND,
  MANAGED_SERVICE_STATUS,
  type ManagedServiceKind,
  type NetworkScope,
  type OrgId,
  type PostgresSpec,
  type RedisSpec,
  SCOPE_REACH_CAPABLE_KINDS,
  type UpdateManagedServiceInput,
} from "@aliturki/stackberth-common/schemas";
import { generateStrongPassword } from "@aliturki/stackberth-common/utils/password";
import {
  environmentsRepository,
  type ManagedServiceRow,
  managedServicesRepository,
  organizationsRepository,
  projectsRepository,
} from "@aliturki/stackberth-db";
import { isUniqueViolation } from "../lib/db-errors";
import { ConflictError, errorMessage, NotFoundError } from "../lib/errors";
import {
  resolveEnvironmentInProject,
  resolveProductionEnvironmentForProject,
} from "../lib/service-environment";
import { resolveDeployTarget } from "./deploy-target";
import {
  applyManagedServiceEnvVars,
  handlerFor,
  listProjectServicesForInjection,
  resolveTargetServiceIds,
  unapplyManagedServiceEnvVars,
} from "./managed-service-env-injector.service";
import { type ApplyContext, HANDLERS } from "./managed-service-handlers";
import {
  type RotatePostgresResult,
  rotatePostgresPassword,
} from "./managed-service-rotation.service";
import { projectService } from "./project.service";

const DEFAULT_ENV_VAR_KEY: Record<string, string> = {
  [MANAGED_SERVICE_KIND.POSTGRES]: "DATABASE_URL",
  [MANAGED_SERVICE_KIND.REDIS]: "REDIS_URL",
  [MANAGED_SERVICE_KIND.OBJECT_STORE]: "S3",
};

const K8S_DNS_LABEL_MAX = 63;
const VALKEY_BACKUP_SUFFIX_LEN = "-backup".length;
const CRONJOB_NAME_CEILING = 52;
const REDIS_BASE_NAME_MAX = CRONJOB_NAME_CEILING - VALKEY_BACKUP_SUFFIX_LEN;
const R2_BUCKET_NAME_MAX = 63;

function assertObjectNameWithinBounds(
  projectSlug: string,
  serviceSlug: string,
  kind: string,
): void {
  const baseName = `${projectSlug}-${serviceSlug}`;
  let cap: number;
  switch (kind) {
    case MANAGED_SERVICE_KIND.REDIS:
      cap = REDIS_BASE_NAME_MAX;
      break;
    case MANAGED_SERVICE_KIND.OBJECT_STORE:
      cap = R2_BUCKET_NAME_MAX - "stackberth-".length;
      break;
    default:
      cap = K8S_DNS_LABEL_MAX;
  }
  if (baseName.length > cap) {
    throw new ConflictError(
      `Combined project + service slug "${baseName}" is ${baseName.length} chars; cap for kind '${kind}' is ${cap}. Shorten the service slug.`,
      "managed_service.name_too_long",
    );
  }
}

async function injectForRow(
  row: ManagedServiceRow,
  orgId: OrgId,
): Promise<void> {
  const services = await listProjectServicesForInjection(row.projectId, orgId);
  const targets = resolveTargetServiceIds(row, services);
  await applyManagedServiceEnvVars(row, targets);
}

async function reconcileManagedServiceScope(
  orgId: OrgId,
  row: ManagedServiceRow,
  scope: NetworkScope,
): Promise<void> {
  const handler = handlerFor(row);
  const project = await projectsRepository.getById(row.projectId, orgId);
  if (!project) throw new NotFoundError("Project");
  const org = await organizationsRepository.getById(orgId);
  if (!org) throw new NotFoundError("Organization");
  const environment = await environmentsRepository.getById(row.environmentId);
  if (!environment) throw new NotFoundError("Environment");
  const target = await resolveDeployTarget({
    orgId,
    project,
    env: environment,
  });
  const ctx: ApplyContext = {
    org: { id: orgId, slug: org.slug },
    project: { id: project.id, slug: project.slug },
    target: {
      kind: target.kind,
      client: target.client,
      namespace: target.namespace,
    },
    environment: { id: row.environmentId },
  };
  await handler.reconcileScope(row, ctx, scope);
}

export const managedServiceService = {
  async create(
    orgId: OrgId,
    userId: string,
    input: CreateManagedServiceInput,
  ): Promise<ManagedServiceRow> {
    const org = await organizationsRepository.getById(orgId);
    if (!org) throw new NotFoundError("Organization");

    // No project chosen: auto-create a fresh 1:1 project so the database is a
    // first-class top-level service. Otherwise land in the chosen project.
    const project = input.projectId
      ? await projectsRepository.getById(input.projectId, orgId)
      : (
          await projectService.create(orgId, userId, {
            displayName: input.displayName ?? input.slug,
          })
        ).project;
    if (!project) throw new NotFoundError("Project");
    assertObjectNameWithinBounds(project.slug, input.slug, input.spec.kind);

    const environment = input.environmentId
      ? await resolveEnvironmentInProject(input.environmentId, project.id)
      : await resolveProductionEnvironmentForProject(project.id);

    const envVarKey = input.envVarKey ?? DEFAULT_ENV_VAR_KEY[input.spec.kind];

    // Resolve the bootstrap password (BYO or generated) and strip it
    // from the spec before persisting; plaintext passwords never land
    // in the managed_service.spec JSONB column. The K8s basic-auth
    // Secret the handler writes is the only durable home.
    let bootstrap: ApplyContext["bootstrap"];
    let persistedSpec: CreateManagedServiceInput["spec"] = input.spec;
    if (input.spec.kind === MANAGED_SERVICE_KIND.POSTGRES) {
      const pgSpec = input.spec as PostgresSpec;
      const resolvedPassword = pgSpec.password ?? generateStrongPassword();
      bootstrap = { postgresPassword: resolvedPassword };
      const { password: _, ...sanitized } = pgSpec;
      persistedSpec = sanitized as CreateManagedServiceInput["spec"];
    } else if (input.spec.kind === MANAGED_SERVICE_KIND.REDIS) {
      const redisSpec = input.spec as RedisSpec;
      const resolvedPassword = redisSpec.password ?? generateStrongPassword();
      bootstrap = { valkeyPassword: resolvedPassword };
      const { password: _, ...sanitized } = redisSpec;
      persistedSpec = sanitized as CreateManagedServiceInput["spec"];
    }

    let row: ManagedServiceRow;
    try {
      row = await managedServicesRepository.create({
        organizationId: orgId,
        projectId: project.id,
        environmentId: environment.id,
        kind: input.spec.kind,
        slug: input.slug,
        displayName: input.displayName ?? input.slug,
        spec: persistedSpec,
        networkScope: input.networkScope,
        envVarKey,
        attachToAllServices: input.attachToAllServices,
        attachServiceIds: input.attachServiceIds,
      });
    } catch (err) {
      if (isUniqueViolation(err, "managed_service_project_slug_uidx")) {
        throw new ConflictError(
          `Managed service "${input.slug}" already exists in this project`,
          "managed_service.slug_taken",
        );
      }
      if (isUniqueViolation(err, "managed_service_project_env_var_key_uidx")) {
        throw new ConflictError(
          `Env var "${envVarKey}" is already used by another managed service in this project/environment; pass envVarKey to override`,
          "managed_service.env_var_key_taken",
        );
      }
      throw err;
    }

    // Provision on the cluster in the background: return the pending row now
    // and let the UI poll status. Blocking the response on ensureScaffold +
    // apply (host-apiserver round-trips, or a long hang when unreachable) is
    // what stranded the caller on a spinner. A failure marks the row FAILED
    // with the reason so the detail page shows it instead of hanging.
    void (async () => {
      try {
        const target = await resolveDeployTarget({
          orgId,
          project,
          env: environment,
        });
        await target.ensureScaffold();
        const ctx: ApplyContext = {
          org: { id: orgId, slug: org.slug },
          project: { id: project.id, slug: project.slug },
          target: {
            kind: target.kind,
            client: target.client,
            namespace: target.namespace,
          },
          environment: { id: environment.id },
          bootstrap,
        };
        const result = await HANDLERS[input.spec.kind].apply(row, ctx);
        if (result.injectImmediately) {
          const refreshed = await managedServicesRepository.findAnyById(row.id);
          if (refreshed) await injectForRow(refreshed, orgId);
        }
      } catch (err) {
        await managedServicesRepository.updateStatus(row.id, {
          status: MANAGED_SERVICE_STATUS.FAILED,
          statusMessage: `provisioning failed: ${errorMessage(err)}`,
        });
      }
    })();

    return row;
  },

  async getById(orgId: OrgId, id: string): Promise<ManagedServiceRow> {
    const row = await managedServicesRepository.getById(id, orgId);
    if (!row) throw new NotFoundError("Managed service");
    return row;
  },

  async getCredentials(orgId: OrgId, id: string) {
    const row = await managedServicesRepository.getById(id, orgId);
    if (!row) throw new NotFoundError("Managed service");
    const handler = handlerFor(row);
    if (!handler.getCredentials) return null;
    return handler.getCredentials(row);
  },

  async listByProject(
    orgId: OrgId,
    projectId: string,
  ): Promise<ManagedServiceRow[]> {
    const project = await projectsRepository.getById(projectId, orgId);
    if (!project) throw new NotFoundError("Project");
    return managedServicesRepository.listByProject(projectId, orgId);
  },

  listByOrg(orgId: OrgId): Promise<ManagedServiceRow[]> {
    return managedServicesRepository.listByOrg(orgId);
  },

  // Org-scoped list with the owning project's slug + display name attached,
  // for the resource-centric Databases list (project chip per row).
  async listByOrgWithProject(orgId: OrgId): Promise<
    Array<{
      row: ManagedServiceRow;
      project: { slug: string; displayName: string };
    }>
  > {
    const [rows, projects] = await Promise.all([
      managedServicesRepository.listByOrg(orgId),
      projectsRepository.list(orgId),
    ]);
    const projectById = new Map(projects.map((p) => [p.id, p]));
    return rows.map((row) => {
      const project = projectById.get(row.projectId);
      return {
        row,
        project: {
          slug: project?.slug ?? "",
          displayName: project?.displayName ?? "",
        },
      };
    });
  },

  async update(
    orgId: OrgId,
    id: string,
    patch: UpdateManagedServiceInput,
  ): Promise<ManagedServiceRow> {
    const existing = await managedServicesRepository.getById(id, orgId);
    if (!existing) throw new NotFoundError("Managed service");

    // Network-scope flip. Desired state persists first; the cluster reconcile
    // follows and always runs when `networkScope` is supplied, so a retry after
    // a partial failure repairs the reach instead of skipping it.
    if (patch.networkScope !== undefined) {
      if (
        !SCOPE_REACH_CAPABLE_KINDS.includes(existing.kind as ManagedServiceKind)
      ) {
        throw new ConflictError(
          `Managed service kind "${existing.kind}" has no external reach mode`,
          "managed_service.scope_not_supported",
        );
      }
      if (existing.networkScope !== patch.networkScope) {
        await managedServicesRepository.update(id, orgId, {
          networkScope: patch.networkScope,
        });
      }
      await reconcileManagedServiceScope(orgId, existing, patch.networkScope);
    }

    let updated: ManagedServiceRow | null;
    try {
      updated = await managedServicesRepository.update(id, orgId, {
        displayName: patch.displayName ?? existing.displayName,
        envVarKey: patch.envVarKey ?? existing.envVarKey,
        attachToAllServices:
          patch.attachToAllServices ?? existing.attachToAllServices,
        attachServiceIds: patch.attachServiceIds ?? existing.attachServiceIds,
      });
    } catch (err) {
      if (isUniqueViolation(err, "managed_service_project_env_var_key_uidx")) {
        throw new ConflictError(
          `Env var "${patch.envVarKey}" is already used by another managed service`,
          "managed_service.env_var_key_taken",
        );
      }
      throw err;
    }
    if (!updated) throw new NotFoundError("Managed service");

    if (existing.status !== MANAGED_SERVICE_STATUS.HEALTHY) return updated;

    const projectServices = await listProjectServicesForInjection(
      updated.projectId,
      orgId,
    );
    const oldTargets = new Set(
      resolveTargetServiceIds(existing, projectServices),
    );
    const newTargets = new Set(
      resolveTargetServiceIds(updated, projectServices),
    );
    const keyChanged = existing.envVarKey !== updated.envVarKey;

    if (keyChanged) {
      await unapplyManagedServiceEnvVars(
        existing,
        [...oldTargets],
        existing.envVarKey,
      );
      await applyManagedServiceEnvVars(updated, [...newTargets]);
    } else {
      const removed = [...oldTargets].filter((sid) => !newTargets.has(sid));
      const added = [...newTargets].filter((sid) => !oldTargets.has(sid));
      if (removed.length) await unapplyManagedServiceEnvVars(updated, removed);
      if (added.length) await applyManagedServiceEnvVars(updated, added);
    }

    return updated;
  },

  rotatePostgresPassword(
    orgId: OrgId,
    id: string,
  ): Promise<RotatePostgresResult> {
    return rotatePostgresPassword(orgId, id);
  },

  async delete(orgId: OrgId, id: string): Promise<ManagedServiceRow> {
    const row = await managedServicesRepository.getById(id, orgId);
    if (!row) throw new NotFoundError("Managed service");

    const project = await projectsRepository.getById(row.projectId, orgId);
    if (!project) throw new NotFoundError("Project");

    const org = await organizationsRepository.getById(orgId);
    if (!org) throw new NotFoundError("Organization");

    const environment = await environmentsRepository.getById(row.environmentId);
    if (!environment) throw new NotFoundError("Environment");
    const target = await resolveDeployTarget({
      orgId,
      project,
      env: environment,
    });

    await managedServicesRepository.updateStatus(row.id, {
      status: MANAGED_SERVICE_STATUS.SUPERSEDED,
      statusMessage: "deleting",
    });

    const projectServices = await listProjectServicesForInjection(
      row.projectId,
      orgId,
    );
    const targets = resolveTargetServiceIds(row, projectServices);
    await unapplyManagedServiceEnvVars(row, targets);

    const ctx: ApplyContext = {
      org: { id: orgId, slug: org.slug },
      project: { id: project.id, slug: project.slug },
      target: {
        kind: target.kind,
        client: target.client,
        namespace: target.namespace,
      },
      environment: { id: row.environmentId },
    };
    const handler = handlerFor(row);
    if (!handler) {
      throw new ConflictError(
        `Unknown managed-service kind "${row.kind}"; cannot clean up`,
        "managed_service.unknown_kind",
      );
    }
    await handler.cleanup(row, ctx);

    const deleted = await managedServicesRepository.softDelete(id, orgId);
    if (!deleted) throw new NotFoundError("Managed service");
    return deleted;
  },
};
