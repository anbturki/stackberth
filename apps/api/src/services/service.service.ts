import { DEFAULT_SERVICE_PORT } from "@aliturki/stackberth-common/constants";
import {
  type CreateServiceInput,
  deriveServiceSlug,
  NETWORK_SCOPES,
  type OrgId,
  SERVICE_BUILDER,
  SOURCE_KIND,
  type UpdateServiceInput,
} from "@aliturki/stackberth-common/schemas";
import { k8s, sourceStore } from "@aliturki/stackberth-core/clients";
import {
  envSecretName,
  interceptorExternalNameSvcName,
  MANAGED_KINDS,
  workspaceReachNpName,
} from "@aliturki/stackberth-core/manifest";
import {
  buildJobsRepository,
  type EnvironmentRow,
  environmentsRepository,
  managedServicesRepository,
  organizationsRepository,
  type ProjectRow,
  projectsRepository,
  type ServiceRow,
  serviceDeploysRepository,
  servicesRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";
import { createId } from "@paralleldrive/cuid2";
import { BadRequestError, errorMessage, NotFoundError } from "../lib/errors";
import { isVerifyTimeout, raceVerifyTimeout } from "../lib/host-verify-timeout";
import { serializeService } from "../lib/serialize";
import { removeAppEdgeCert } from "./app-edge-cert.service";
import { buildOrchestratorService } from "./build-orchestrator.service";
import { resolveDeployTarget } from "./deploy-target";
import { githubService } from "./github.service";
import { applyManagedServiceEnvVars } from "./managed-service-env-injector.service";
import { projectService } from "./project.service";
import { serviceCustomDomainService } from "./service-custom-domain.service";
import { buildIngressHost } from "./service-deploy.service";
import { serviceEnvVarService } from "./service-env-var.service";
import {
  type RuntimeRollup,
  rollupRuntime,
  type ServiceInstanceSnapshot,
  serviceRuntimeService,
} from "./service-runtime.service";
import { sourceUploadService } from "./source-upload.service";

// DB-cheap enriched service view: base row (archiveKey stripped) + public
// hostname/url + latest deploy status + runtime rollup. No live-cluster read.
export type ServiceSummary = ReturnType<typeof serializeService> & {
  hostname: string | null;
  url: string | null;
  deployStatus: string | null;
  runtime: RuntimeRollup;
};

export type ServiceDetail = ServiceSummary & {
  productionEnvironmentId: string | null;
};

export const serviceService = {
  async create(
    orgId: OrgId,
    userId: string,
    input: CreateServiceInput,
  ): Promise<ServiceRow> {
    // No project chosen: auto-create a fresh 1:1 project (Railway-shaped
    // default). Otherwise land in the chosen project after ownership check.
    const projectId = input.projectId
      ? await assertOwnedProjectId(input.projectId, orgId)
      : (
          await projectService.create(orgId, userId, {
            displayName: input.displayName,
          })
        ).project.id;

    // Re-validate server-side that the archive belongs to this org.
    // confirmUpload enforces the sources/<orgId>/ prefix.
    if (input.sourceKind === SOURCE_KIND.UPLOAD) {
      if (!input.archiveKey) {
        throw new BadRequestError(
          "Upload source requires an archive",
          "service.no_archive",
        );
      }
      await sourceUploadService.confirmUpload(orgId, input.archiveKey);
    }

    // Resolve credential cuid2 to GH numeric installation id; null for
    // image-builder services.
    const installationId = input.installationId
      ? await githubService.resolveInstallationId(orgId, input.installationId)
      : null;

    const port =
      input.port ??
      (await detectExposePort(input, installationId)) ??
      DEFAULT_SERVICE_PORT;

    // Slug = name + a fragment of the row id, unique by construction across
    // the whole tenant. The ingress host is <slug>.<tenant base> with no
    // project/org labels, so a name-only slug would collide across projects.
    const id = createId();
    const slug = `${deriveServiceSlug(input.displayName)}-${id.slice(0, 5)}`;
    const row = await servicesRepository.create({
      id,
      organizationId: orgId,
      projectId,
      slug,
      displayName: input.displayName,
      kind: input.kind,
      repoFullName: input.repoFullName ?? null,
      installationId,
      defaultBranch: input.defaultBranch,
      sourceKind: input.sourceKind,
      archiveKey: input.archiveKey ?? null,
      builder: input.builder,
      dockerfilePath: input.dockerfilePath,
      buildContext: input.buildContext,
      imageRef: input.imageRef ?? null,
      port,
      networkScope: input.networkScope,
      scaleToZero: input.scaleToZero,
      // Scaling/health config is validated by createServiceInputSchema's refines
      // (min<max, scaleToZero excludes HPA + requires public); persist it here so
      // a sized create isn't silently dropped (matters for one-shot MCP creates).
      replicas: input.replicas ?? null,
      cpu: input.cpu ?? null,
      memory: input.memory ?? null,
      maxReplicas: input.maxReplicas ?? null,
      autoscaleCpuPercent: input.autoscaleCpuPercent ?? null,
      healthCheckPath: input.healthCheckPath ?? null,
      healthCheckInitialDelaySeconds:
        input.healthCheckInitialDelaySeconds ?? null,
      createdBy: userId,
    });

    // User-supplied inline env vars: applied (awaited) before the response
    // returns so they're persisted ahead of the first deploy the client
    // kicks off next. Reuses the encrypted apply path the env-vars tab uses;
    // omitting environmentId targets the project's production environment.
    if (input.envVars && input.envVars.length > 0) {
      await serviceEnvVarService.applyBatch(orgId, row.id, {
        upserts: input.envVars,
        deletes: [],
      });
    }

    void inheritManagedEnvVars(row.id, row.projectId).catch((err) =>
      console.warn(
        "[service.create] managed env inherit failed",
        { serviceId: row.id },
        errorMessage(err),
      ),
    );

    return row;
  },

  async getById(orgId: OrgId, id: string): Promise<ServiceRow> {
    const row = await servicesRepository.getById(id, orgId);
    if (!row) throw new NotFoundError("Service");
    return row;
  },

  // DB-cheap per-service enrichment shared by the detail view and the project
  // overview. tenant is passed in so a caller enriching many services resolves
  // it once. opts.pod feeds a pre-read live snapshot into the rollup (detail
  // only); omitted, the rollup is derived from deploy/build state alone.
  async summarize(
    orgId: OrgId,
    row: ServiceRow,
    tenant: { id: string; slug: string } | null,
    opts: { pod?: ServiceInstanceSnapshot | null } = {},
  ): Promise<ServiceSummary> {
    const [latestDeploy, recentBuilds] = await Promise.all([
      serviceDeploysRepository.latestForService(row.id, orgId),
      buildJobsRepository.listByService(row.id, orgId, { limit: 1 }),
    ]);
    const hostname = publicHostname(row, tenant);
    const runtime = rollupRuntime({
      pod: opts.pod ?? null,
      deploy: latestDeploy,
      build: recentBuilds[0] ?? null,
    });
    return {
      ...serializeService(row),
      hostname,
      url: hostname ? `https://${hostname}` : null,
      deployStatus: latestDeploy?.status ?? null,
      runtime,
    };
  },

  // Full detail = summary + production env id, with an optional bounded live
  // instance read (opts.live) so the web detail page can distinguish running vs
  // crashed. The MCP read tool leaves live off (DB-cheap) and defers live
  // instance state to get_service_status, so a listing agent never hits the
  // tailnet.
  async getDetail(
    orgId: OrgId,
    id: string,
    opts: { live?: boolean } = {},
  ): Promise<ServiceDetail> {
    const row = await this.getById(orgId, id);
    const [org, prodEnv, pod] = await Promise.all([
      organizationsRepository.getById(orgId),
      environmentsRepository.getProductionForProject(row.projectId),
      opts.live ? liveInstanceSnapshot(row.id, orgId) : Promise.resolve(null),
    ]);
    const tenant = org ? await tenantsRepository.getById(org.tenantId) : null;
    const summary = await this.summarize(orgId, row, tenant, { pod });
    return { ...summary, productionEnvironmentId: prodEnv?.id ?? null };
  },

  // Ship a new uploaded version: verify the archive belongs to this org
  // (confirmUpload enforces the sources/<orgId>/ prefix) and swap it onto the
  // service row before the deploy enqueues the build. Upload sources only.
  async replaceUploadArchive(
    orgId: OrgId,
    id: string,
    archiveKey: string,
  ): Promise<void> {
    const row = await this.getById(orgId, id);
    if (row.sourceKind !== SOURCE_KIND.UPLOAD) {
      throw new BadRequestError(
        "Only upload-sourced apps accept a new archive",
        "service.not_upload_source",
      );
    }
    await sourceUploadService.confirmUpload(orgId, archiveKey);
    await servicesRepository.setArchiveKey(id, orgId, archiveKey);
  },

  async list(
    orgId: OrgId,
    projectId: string,
    opts: { slug?: string; includeArchived?: boolean } = {},
  ): Promise<ServiceRow[]> {
    if (opts.slug) {
      const row = await servicesRepository.getByProjectIdAndSlug(
        projectId,
        opts.slug,
        orgId,
      );
      return row ? [row] : [];
    }
    return servicesRepository.listByProject(projectId, orgId, {
      includeArchived: opts.includeArchived ?? false,
    });
  },

  async update(
    orgId: OrgId,
    id: string,
    patch: UpdateServiceInput,
  ): Promise<ServiceRow> {
    const current = await servicesRepository.getById(id, orgId);
    if (!current) throw new NotFoundError("Service");
    assertScaleToZeroInvariants(current, patch);
    const row = await servicesRepository.update(id, orgId, patch);
    if (!row) throw new NotFoundError("Service");
    return row;
  },

  // Soft-archive the app. A project can now hold many services + databases,
  // so only tear down the project wrapper once it holds no other live
  // resource. Both the app and (when empty) the project are reversible.
  async archive(orgId: OrgId, id: string): Promise<ServiceRow> {
    const row = await servicesRepository.archive(id, orgId);
    if (!row) throw new NotFoundError("Service");
    // Cascade-clean the BYO custom domain (CF hostname -> columns). Best-effort:
    // a Cloudflare hiccup must not block the archive.
    await serviceCustomDomainService
      .remove(orgId, id)
      .catch((err: unknown) =>
        console.warn(
          "[service.service] archive: custom-domain cleanup failed",
          { serviceId: id },
          errorMessage(err),
        ),
      );
    // The archived row is already soft-deleted, so the emptiness check
    // (which excludes soft-deleted rows) won't count it.
    if (await isProjectEmpty(row.projectId, orgId)) {
      await projectsRepository.softDelete(row.projectId, orgId);
    }
    return row;
  },

  // Delete the app: drain builds, remove synthesized K8s objects in every env
  // namespace, then clear the DB rows. A project can hold many resources now,
  // so only hard-delete the project wrapper (FK cascade clears environments,
  // deploys, builds) once no other live service/database remains; otherwise
  // hard-delete just this service row and leave the shared project standing.
  async hardDelete(orgId: OrgId, id: string): Promise<void> {
    const svc = await servicesRepository.getById(id, orgId);
    if (!svc) throw new NotFoundError("Service");

    await buildOrchestratorService.cancelAllForService(svc.id);

    const project = await projectsRepository.getById(svc.projectId, orgId);
    if (!project) {
      // No wrapper to remove (shouldn't happen); fall back to row-only delete.
      await servicesRepository.hardDelete(id, orgId);
      return;
    }

    const envs = await environmentsRepository.listByProject(project.id);
    for (const env of envs) {
      await deleteServiceWorkloads(orgId, project, env, svc.slug).catch(
        (err: unknown) =>
          console.warn(
            "[service.service] hardDelete: workload cleanup failed",
            { serviceId: svc.id, slug: svc.slug, envSlug: env.slug },
            errorMessage(err),
          ),
      );
    }

    // External-resource cascade-clean: delete the BYO custom-domain hostname
    // (CF hostname -> columns) before the row is gone.
    await serviceCustomDomainService
      .remove(orgId, id)
      .catch((err: unknown) =>
        console.warn(
          "[service.service] hardDelete: custom-domain cleanup failed",
          { serviceId: svc.id, slug: svc.slug },
          errorMessage(err),
        ),
      );

    // External-resource cascade-clean: drop the per-hostname edge certs
    // registered for tunnel-reach clusters (no-ops when none exist).
    const org = await organizationsRepository.getById(orgId);
    const tenant = org ? await tenantsRepository.getById(org.tenantId) : null;
    if (tenant) {
      for (const env of envs) {
        await removeAppEdgeCert(
          buildIngressHost(svc.slug, tenant, env.slug),
        ).catch((err: unknown) =>
          console.warn(
            "[service.service] hardDelete: edge-cert cleanup failed",
            { serviceId: svc.id, slug: svc.slug, envSlug: env.slug },
            errorMessage(err),
          ),
        );
      }
    }

    // External-resource cascade-clean: delete uploaded source archives from
    // object storage. The FK cascade below drops the build_job rows, but not
    // the R2 objects they reference - nothing else ever GCs them.
    const archiveKeys = await buildJobsRepository.listArchiveKeysForService(
      svc.id,
      orgId,
    );
    if (archiveKeys.length > 0) {
      const store = sourceStore.createSourceArchiveStore();
      for (const key of archiveKeys) {
        await store
          .delete(key)
          .catch((err: unknown) =>
            console.warn(
              "[service.service] hardDelete: source-archive cleanup failed",
              { serviceId: svc.id, key },
              errorMessage(err),
            ),
          );
      }
    }

    // Last: failure above leaves rows in place for retry. Remove the service
    // row first so the emptiness check reflects its absence, then tear down
    // the project wrapper only when it holds no other live resource.
    await servicesRepository.hardDelete(id, orgId);
    if (await isProjectEmpty(project.id, orgId)) {
      await projectsRepository.hardDelete(project.id, orgId);
    }
  },
};

// One bounded live-cluster pod read. A slow/unreachable tailnet path otherwise
// stalls bun fetch ~28s, so the timeout wins and the runtime falls back to
// deploy/build state; the client poll fills in live status once reachable.
async function liveInstanceSnapshot(
  serviceId: string,
  orgId: OrgId,
): Promise<ServiceInstanceSnapshot | null> {
  const snap = await raceVerifyTimeout(
    serviceRuntimeService.getInstanceSnapshot(serviceId, orgId),
  ).catch(() => null);
  return snap && !isVerifyTimeout(snap) ? snap : null;
}

// Only public services synthesize an Ingress, so only they have a real address;
// other scopes get null rather than a phantom URL.
function publicHostname(
  row: ServiceRow,
  tenant: { id: string; slug: string } | null,
): string | null {
  if (row.networkScope !== NETWORK_SCOPES.PUBLIC || !tenant) return null;
  return buildIngressHost(row.slug, tenant);
}

// Best-effort removal of synthesized workload objects from the deploy target.
async function deleteServiceWorkloads(
  orgId: OrgId,
  project: ProjectRow,
  env: EnvironmentRow,
  serviceSlug: string,
): Promise<void> {
  const target = await resolveDeployTarget({ orgId, project, env });
  const { client, namespace } = target;
  // Ingress/HPA/PDB/Service before Deployment so a mid-loop failure leaves
  // the Deployment for retry instead of orphaning smaller controllers.
  const refs: Array<{
    apiVersion: string;
    kind: string;
    name: string;
    namespace: string;
  }> = [
    MANAGED_KINDS.ingress,
    MANAGED_KINDS.hpa,
    MANAGED_KINDS.pdb,
    MANAGED_KINDS.service,
    MANAGED_KINDS.deployment,
  ].map((gvk) => ({ ...gvk, name: serviceSlug, namespace }));
  refs.push({
    apiVersion: "v1",
    kind: "Secret",
    name: envSecretName(serviceSlug),
    namespace,
  });
  // Workspace reach NP (workspace scope only; harmless no-op when absent).
  refs.push({
    ...MANAGED_KINDS.networkPolicy,
    name: workspaceReachNpName(serviceSlug),
    namespace,
  });
  // Scale-to-zero pair (scaleToZero services only; harmless no-op when absent):
  // the HTTPScaledObject and the KEDA-interceptor ExternalName bridge.
  refs.push({
    ...MANAGED_KINDS.httpScaledObject,
    name: serviceSlug,
    namespace,
  });
  refs.push({
    apiVersion: "v1",
    kind: "Service",
    name: interceptorExternalNameSvcName(serviceSlug),
    namespace,
  });
  for (const ref of refs) {
    await k8s
      .deleteObject(client, ref)
      .catch((err: unknown) =>
        console.warn(
          "[service.service] hardDelete: synthesized delete failed",
          { kind: ref.kind, name: ref.name },
          errorMessage(err),
        ),
      );
  }
}

// Enforce scale-to-zero invariants against the MERGED (row + patch) state,
// which zod's within-payload refines can't see. KEDA owns the Deployment's
// replica count, so scale-to-zero can't coexist with the CPU HPA; and only a
// public app has an Ingress path the KEDA interceptor can wake.
function assertScaleToZeroInvariants(
  current: ServiceRow,
  patch: UpdateServiceInput,
): void {
  const scaleToZero = patch.scaleToZero ?? current.scaleToZero;
  if (!scaleToZero) return;
  const networkScope = patch.networkScope ?? current.networkScope;
  if (networkScope !== NETWORK_SCOPES.PUBLIC) {
    throw new BadRequestError(
      "Scale-to-zero requires public network scope",
      "service.scale_to_zero_requires_public",
    );
  }
  const maxReplicas =
    patch.maxReplicas !== undefined ? patch.maxReplicas : current.maxReplicas;
  if (maxReplicas !== null) {
    throw new BadRequestError(
      "Scale-to-zero and CPU autoscaling can't both be enabled",
      "service.scale_to_zero_excludes_hpa",
    );
  }
}

async function assertOwnedProjectId(
  projectId: string,
  orgId: OrgId,
): Promise<string> {
  const project = await projectsRepository.getById(projectId, orgId);
  if (!project) throw new NotFoundError("Project");
  return project.id;
}

// A project is empty when no live (non-soft-deleted) service or managed
// service remains in it. Both list helpers already exclude soft-deleted rows.
async function isProjectEmpty(
  projectId: string,
  orgId: OrgId,
): Promise<boolean> {
  const [services, databases] = await Promise.all([
    servicesRepository.listByProject(projectId, orgId),
    managedServicesRepository.listByProject(projectId, orgId),
  ]);
  return services.length === 0 && databases.length === 0;
}

async function inheritManagedEnvVars(
  serviceId: string,
  projectId: string,
): Promise<void> {
  const managed =
    await managedServicesRepository.listAttachAllHealthyForProject(projectId);
  for (const m of managed) {
    if (!m.envVarKey) continue;
    await applyManagedServiceEnvVars(m, [serviceId]);
  }
}

// The image's declared port, for a create that did not specify one. Only the
// git+Dockerfile combination is probed: an `image` builder has no Dockerfile to
// read, and the upload path already ran inspectArchive (which does its own
// EXPOSE parse) before the client got here - re-extracting the tarball to learn
// the same thing would be far more expensive than a single blob read.
//
// Best-effort by contract. A private repo, a moved Dockerfile, a revoked
// installation, or GitHub being down must not fail the create: the caller falls
// back to DEFAULT_SERVICE_PORT, which is exactly the behaviour before detection
// existed.
async function detectExposePort(
  input: CreateServiceInput,
  installationId: number | null,
): Promise<number | null> {
  if (input.sourceKind !== SOURCE_KIND.GIT) return null;
  if (input.builder !== SERVICE_BUILDER.DOCKERFILE) return null;
  if (installationId === null || !input.repoFullName) return null;
  const [owner, repo] = input.repoFullName.split("/");
  if (!owner || !repo) return null;
  try {
    return await githubService.detectExposePort({
      installationId,
      owner,
      repo,
      path: input.dockerfilePath,
      ref: input.defaultBranch,
    });
  } catch (err) {
    console.warn(
      "[service.create] EXPOSE port detection failed; using the default",
      { repoFullName: input.repoFullName, path: input.dockerfilePath },
      errorMessage(err),
    );
    return null;
  }
}
