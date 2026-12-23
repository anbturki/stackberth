import { createHash } from "node:crypto";
import { SERVICE_CUSTOM_DOMAIN_STATUS } from "@aliturki/stackberth-common/constants";
import {
  BUILD_STEP_STATUS,
  DEPLOY_KIND,
  DEPLOY_STATUS,
  DEPLOY_STEP_ORDINAL,
  type DeployServiceInput,
  NETWORK_SCOPES,
  networkScopeSchema,
  type OrgId,
  PRODUCTION_ENV_SLUG,
  RUN_STEP_ORDINAL,
  SERVICE_BUILDER,
  SERVICE_ENV_VAR_SCOPE,
  SOURCE_KIND,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  type AppliedManifests,
  applyServiceManifests,
  DEFAULT_HPA_TARGET_CPU,
  DEFAULT_REPLICAS,
  deriveDeployState,
  type ServiceManifestInput,
  shouldAdvanceDeployStatus,
} from "@aliturki/stackberth-core/manifest";
import {
  buildStepsRepository,
  decryptValue,
  type EnvironmentRow,
  organizationsRepository,
  type ProjectRow,
  projectsRepository,
  type ServiceDeployRow,
  type ServiceRow,
  serviceDeploysRepository,
  serviceEnvVarsRepository,
  servicesRepository,
  tenantsRepository,
  unwrapOrgDek,
} from "@aliturki/stackberth-db";
import { ConflictError, errorMessage, NotFoundError } from "../lib/errors";
import { toTenantFailureMessage } from "../lib/failure-message";
import {
  resolveEnvironmentInProject,
  resolveProductionEnvironmentForService,
} from "../lib/service-environment";
import { tenantAppBaseDomain } from "../lib/tenant-app-host";
import { ensureAppEdgeCert } from "./app-edge-cert.service";
import {
  type ResolvedDeployTarget,
  resolveDeployTarget,
} from "./deploy-target";
import { environmentEnvVarService } from "./environment-env-var.service";
import { githubStatusService } from "./github-status.service";
import { startPodReadinessWatcher } from "./pod-readiness-watcher.service";
import { projectEnvVarService } from "./project-env-var.service";
import { ensurePullSecret, resolveRegistryForOrg } from "./registry";

// App host: <svc>[-<env>].<base>, where <base> is the tenant's app base
// domain (tenantAppBaseDomain): example.com for the platform tenant,
// <tenant>.example.com for external (B2B2C) tenants. Project/org are NOT part
// of the host (apps are flat in the product; the project is hidden), so a
// service slug is effectively tenant-unique for public apps - a cross-project
// duplicate would collide on the ingress host.
// The base routes to that tenant cluster's wildcard record
// (host-cluster-app-dns.service). TLS depends on reach: public-ip serves the
// cluster's cert-manager cert directly; tunnel reach terminates at the CF edge,
// where each 2-level host gets a FREE Cloudflare-for-SaaS custom-hostname cert
// (app-edge-cert.service.ts, 100/zone on the Free plan).
// So there is no need to flatten hosts or buy ACM for nested app domains.
export function buildIngressHost(
  serviceSlug: string,
  tenant: { id: string; slug: string },
  envSlug?: string,
): string {
  const parts =
    envSlug && envSlug !== PRODUCTION_ENV_SLUG
      ? [serviceSlug, envSlug]
      : [serviceSlug];
  return `${parts.join("-")}.${tenantAppBaseDomain(tenant)}`;
}

const RUNTIME_SCOPES = new Set<string>([
  SERVICE_ENV_VAR_SCOPE.RUNTIME,
  SERVICE_ENV_VAR_SCOPE.BOTH,
]);

// Legacy vCluster-era namespace for the managed-service handlers that still
// operate through the old cluster/vCluster path. The namespace deploy-target
// adapter resolves its own org-scoped namespace via the deploy-target port
// instead; this function only survives for postgres/redis handler ExternalName
// bridges until managed services migrate to the deploy-target port.
export function namespaceForEnvironment(
  project: ProjectRow,
  env: EnvironmentRow,
): string {
  return env.slug === PRODUCTION_ENV_SLUG
    ? "default"
    : `${project.slug}-${env.slug}`;
}

async function fetchEnvForDeploy(
  serviceId: string,
  projectId: string,
  orgId: OrgId,
  environmentId: string,
): Promise<Record<string, string>> {
  // Precedence: Service > Environment > Project (later overwrites).
  const out: Record<string, string> = {};

  const projectVars = await projectEnvVarService.listDecryptedForDeploy(
    orgId,
    projectId,
  );
  for (const v of projectVars) {
    if (RUNTIME_SCOPES.has(v.scope)) out[v.key] = v.value;
  }

  const envVars = await environmentEnvVarService.listDecryptedForDeploy(
    orgId,
    environmentId,
  );
  for (const v of envVars) {
    if (RUNTIME_SCOPES.has(v.scope)) out[v.key] = v.value;
  }

  const serviceRows = await serviceEnvVarsRepository.listForService(
    serviceId,
    orgId,
    environmentId,
  );
  const runtimeServiceRows = serviceRows.filter((r) =>
    RUNTIME_SCOPES.has(r.scope),
  );
  if (runtimeServiceRows.length > 0) {
    const dek = await unwrapOrgDek(orgId);
    for (const row of runtimeServiceRows) {
      out[row.key] = await decryptValue(dek, row.valueCt, {
        orgId,
        serviceId: row.serviceId,
        environmentId: row.environmentId,
        key: row.key,
      });
    }
  }

  return out;
}

function buildResources(
  service: ServiceRow,
): NonNullable<ServiceManifestInput["resources"]> | undefined {
  const r: NonNullable<ServiceManifestInput["resources"]> = {};
  if (service.cpu) r.cpu = service.cpu;
  if (service.memory) r.memory = service.memory;
  return Object.keys(r).length > 0 ? r : undefined;
}

function buildProbeShape(
  service: ServiceRow,
): ServiceManifestInput["probes"] | undefined {
  if (!service.healthCheckPath) return undefined;
  const shape = {
    path: service.healthCheckPath,
    ...(service.healthCheckInitialDelaySeconds !== null
      ? { initialDelaySeconds: service.healthCheckInitialDelaySeconds }
      : {}),
  };
  return { liveness: shape, readiness: shape };
}

function buildManifestInput(
  service: ServiceRow,
  orgSlug: string,
  tenant: { id: string; slug: string },
  env: EnvironmentRow,
  envSecret: Record<string, string>,
  ingressClassName: string,
  namespace: string,
): ServiceManifestInput {
  if (!service.imageRef) {
    throw new ConflictError(
      "Service has no built image yet; trigger a build first",
      "service.no_image",
    );
  }
  const networkScope = networkScopeSchema.parse(service.networkScope);
  const input: ServiceManifestInput = {
    serviceId: service.id,
    serviceSlug: service.slug,
    organizationId: service.organizationId,
    organizationSlug: orgSlug,
    namespace,
    networkScope,
    imageRef: service.imageRef,
    port: service.port,
    envSecret,
    ingress: {
      enabled: networkScope === NETWORK_SCOPES.PUBLIC,
      host: buildIngressHost(service.slug, tenant, env.slug),
      ingressClassName,
      // buildIngressHost always emits a single-label host under the tenant's
      // app wildcard (`*.<tenant>.example.com`, `*.example.com` for the
      // platform tenant), so the cluster's wildcard default cert covers it - no
      // per-host issuance, no "not private" window. Custom BYO domains (future)
      // build their own host and stay per-host.
      wildcardCovered: true,
    },
  };
  // Route a BYO custom domain only once it is verified: an unverified host
  // must never reach the app. Cloudflare-for-SaaS edge-terminates its TLS, so
  // the origin adds it as a second exact-host Ingress rule (see synthesizeIngress).
  if (
    service.customDomain &&
    service.customDomainStatus === SERVICE_CUSTOM_DOMAIN_STATUS.ACTIVE
  ) {
    input.ingress.customHost = service.customDomain;
  }
  if (service.replicas !== null) input.replicas = service.replicas;
  const resources = buildResources(service);
  if (resources) input.resources = resources;
  const probes = buildProbeShape(service);
  if (probes) input.probes = probes;
  // Paused (spend-cap stop): pin to 0 replicas and drop every scaler so apply
  // prunes the HPA/HTTPScaledObject and nothing scales it back up. Skip the rest.
  if (service.paused) {
    input.paused = true;
    return input;
  }
  if (service.maxReplicas !== null) {
    input.autoscaling = {
      minReplicas: service.replicas ?? DEFAULT_REPLICAS,
      maxReplicas: service.maxReplicas,
      targetCpuPercent: service.autoscaleCpuPercent ?? DEFAULT_HPA_TARGET_CPU,
    };
  }
  // Availability during host drains is platform-derived, not tenant-set: keep
  // one instance up only when the service runs 2+ (a PDB on a single-instance
  // service would set PodDisruptionsAllowed=0 and hang node drains forever).
  const baseReplicas = service.replicas ?? DEFAULT_REPLICAS;
  if (!service.scaleToZero && baseReplicas >= 2) {
    input.pdb = { minAvailable: 1 };
  }
  if (service.scaleToZero) input.scaleToZero = true;
  return input;
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = sortKeysDeep(obj[key]);
    }
    return sorted;
  }
  return value;
}

function manifestInputDigest(input: ServiceManifestInput): string {
  return createHash("sha256")
    .update(JSON.stringify(sortKeysDeep(input)))
    .digest("hex");
}

type InternalDeployInput = DeployServiceInput & { environmentId?: string };

export const serviceDeployService = {
  async create(
    orgId: OrgId,
    serviceId: string,
    input: InternalDeployInput,
  ): Promise<ServiceDeployRow> {
    const service = await servicesRepository.getById(serviceId, orgId);
    if (!service) throw new NotFoundError("Service");
    if (service.deletedAt) {
      throw new ConflictError(
        "Service is archived; unarchive before deploying",
        "service.archived",
      );
    }
    // builder=image and upload source don't need a connected repo.
    if (
      service.builder !== SERVICE_BUILDER.IMAGE &&
      service.sourceKind !== SOURCE_KIND.UPLOAD &&
      !service.repoFullName
    ) {
      throw new ConflictError(
        "Service is not connected to a repository",
        "service.no_repo",
      );
    }

    const org = await organizationsRepository.getById(orgId);
    if (!org) throw new NotFoundError("Organization");

    const tenant = await tenantsRepository.getById(org.tenantId);
    if (!tenant) throw new NotFoundError("Tenant");

    const project = await projectsRepository.getById(service.projectId, orgId);
    if (!project) throw new NotFoundError("Project");

    const environment = input.environmentId
      ? await resolveEnvironmentInProject(
          input.environmentId,
          service.projectId,
        )
      : await resolveProductionEnvironmentForService(service);

    const target = await resolveDeployTarget({
      orgId,
      project,
      env: environment,
    });
    await target.ensureScaffold();
    // The synthesized Deployment references the pull Secret by name; write it
    // into the namespace before the workload lands so the first pull resolves.
    const resolvedRegistry = await resolveRegistryForOrg(orgId);
    await ensurePullSecret(
      target.client,
      target.namespace,
      orgId,
      resolvedRegistry,
    );

    const envSecret = await fetchEnvForDeploy(
      service.id,
      service.projectId,
      orgId,
      environment.id,
    );
    const manifestInput = buildManifestInput(
      service,
      org.slug,
      tenant,
      environment,
      envSecret,
      target.ingressClassName,
      target.namespace,
    );
    const digest = manifestInputDigest(manifestInput);

    // Close out any prior in-flight rollout for this service before opening a
    // new row, so a redeploy that recovers a crashlooping/stuck deploy leaves
    // the old row as `superseded` (not lingering `syncing`/`failed`) and the
    // Deploys tab shows the new attempt as the live one. The push webhook
    // supersedes earlier (at build enqueue); this covers manual + MCP deploys.
    await serviceDeploysRepository.supersedeInFlightForService(service.id);

    const row = await serviceDeploysRepository.create({
      organizationId: orgId,
      clusterId: null,
      environmentId: environment.id,
      serviceId: service.id,
      slug: service.slug,
      kind: DEPLOY_KIND.SYNTHESIZED,
      spec: {
        kind: DEPLOY_KIND.SYNTHESIZED,
        imageRef: manifestInput.imageRef,
        hostname: manifestInput.ingress.host,
        namespace: manifestInput.namespace,
        manifestInputDigest: digest,
      },
      status: DEPLOY_STATUS.PENDING,
      statusMessage: null,
      appliedRevision: null,
      commitSha: input.commitSha ?? null,
      commitMessage: input.commitMessage ?? null,
      commitAuthorLogin: input.commitAuthorLogin ?? null,
      triggeredBy: input.triggeredBy,
    });

    // Tunnel-reach clusters need a per-hostname edge cert before the app URL
    // resolves; registration is free-tier CF-for-SaaS and never blocks the
    // deploy (the Ingress works either way once the cert lands).
    if (manifestInput.ingress.enabled) {
      void ensureAppEdgeCert(tenant.id, manifestInput.ingress.host).catch(
        (err: unknown) =>
          console.warn(
            "[service-deploy] app edge-cert registration failed",
            { host: manifestInput.ingress.host },
            errorMessage(err),
          ),
      );
    }

    void applyAndUpdateStatus(
      target,
      manifestInput,
      row.id,
      orgId,
      service,
      input.buildJobId,
    );

    return row;
  },

  // Re-apply a service's CURRENT desired state to its cluster without a rebuild:
  // synthesize from the service row (which now carries the paused flag) and SSA.
  // Used by the spend-cap reconciler to pause (replicas 0, HPA pruned) or resume
  // a service using its already-built image. Production environment only today;
  // multi-environment pause is an additive follow-up.
  async reapply(
    orgId: OrgId,
    serviceId: string,
  ): Promise<{ serviceId: string; slug: string; paused: boolean }> {
    const service = await servicesRepository.getById(serviceId, orgId);
    if (!service) throw new NotFoundError("Service");
    if (service.deletedAt) {
      throw new ConflictError(
        "Service is archived; unarchive before reapplying",
        "service.archived",
      );
    }
    if (!service.imageRef) {
      throw new ConflictError(
        "Service has not been deployed yet",
        "service.no_image",
      );
    }

    const org = await organizationsRepository.getById(orgId);
    if (!org) throw new NotFoundError("Organization");
    const tenant = await tenantsRepository.getById(org.tenantId);
    if (!tenant) throw new NotFoundError("Tenant");
    const project = await projectsRepository.getById(service.projectId, orgId);
    if (!project) throw new NotFoundError("Project");
    const environment = await resolveProductionEnvironmentForService(service);

    const target = await resolveDeployTarget({
      orgId,
      project,
      env: environment,
    });
    await target.ensureScaffold();
    const resolvedRegistry = await resolveRegistryForOrg(orgId);
    await ensurePullSecret(
      target.client,
      target.namespace,
      orgId,
      resolvedRegistry,
    );
    const envSecret = await fetchEnvForDeploy(
      service.id,
      service.projectId,
      orgId,
      environment.id,
    );
    const manifestInput = buildManifestInput(
      service,
      org.slug,
      tenant,
      environment,
      envSecret,
      target.ingressClassName,
      target.namespace,
    );
    await applyServiceManifests(target.client, manifestInput);
    return {
      serviceId: service.id,
      slug: service.slug,
      paused: service.paused,
    };
  },
};

async function applyAndUpdateStatus(
  target: ResolvedDeployTarget,
  manifestInput: ServiceManifestInput,
  rowId: string,
  orgId: OrgId,
  service: ServiceRow,
  buildJobId: string | undefined,
): Promise<void> {
  const t0 = Date.now();
  try {
    const applied = await applyServiceManifests(target.client, manifestInput);
    const elapsedMs = Date.now() - t0;
    const updated = await serviceDeploysRepository.updateStatus(rowId, orgId, {
      status: DEPLOY_STATUS.SYNCING,
    });
    if (updated) void githubStatusService.reportTransition(service, updated);
    if (buildJobId) {
      await buildStepsRepository
        .setStepLogIfEmpty(
          buildJobId,
          DEPLOY_STEP_ORDINAL,
          renderDeployLog(manifestInput, applied, elapsedMs),
        )
        .catch(() => {});
      await buildStepsRepository
        .setStepStatus(
          buildJobId,
          DEPLOY_STEP_ORDINAL,
          BUILD_STEP_STATUS.SUCCEEDED,
        )
        .catch(() => {});
      startPodReadinessWatcher({
        buildJobId,
        client: target.client,
        namespace: manifestInput.namespace,
        serviceSlug: manifestInput.serviceSlug,
        endpoint: {
          url: manifestInput.ingress.enabled
            ? `https://${manifestInput.ingress.host}`
            : null,
          isPublic: manifestInput.ingress.enabled,
        },
      });
    }
    await settleIfRolloutComplete(target, manifestInput, rowId, orgId, service);
  } catch (err: unknown) {
    const raw = errorMessage(err);
    // Raw apply errors carry k8s namespace/quota/webhook detail: keep them in
    // the operator log + the deploy step log (the diagnostic channel), but the
    // tenant-facing statusMessage gets a product phrase.
    console.error(
      "[service-deploy] manifest apply failed",
      { rowId, orgId, namespace: manifestInput.namespace },
      raw,
    );
    const tenantMessage = toTenantFailureMessage(raw);
    await serviceDeploysRepository.updateStatus(rowId, orgId, {
      status: DEPLOY_STATUS.FAILED,
      statusMessage: tenantMessage,
    });
    if (buildJobId) {
      await buildStepsRepository
        .setStepLogIfEmpty(
          buildJobId,
          DEPLOY_STEP_ORDINAL,
          `Failed to apply the deployment:\n\n${raw}`,
        )
        .catch(() => {});
      await buildStepsRepository
        .setStepStatus(
          buildJobId,
          DEPLOY_STEP_ORDINAL,
          BUILD_STEP_STATUS.FAILED,
          tenantMessage,
        )
        .catch(() => {});
      await buildStepsRepository
        .setStepStatus(
          buildJobId,
          RUN_STEP_ORDINAL,
          BUILD_STEP_STATUS.SKIPPED,
          "Deploy failed; container was not started",
        )
        .catch(() => {});
    }
  }
}

// The status watch starts from "now" with no initial list, so a re-apply that
// produces no Deployment change (identical manifest, workload already healthy)
// emits no event and the row would hang on SYNCING forever. Read the Deployment
// once right after apply: if the rollout for the applied generation is already
// complete, derive and promote immediately. In-flight rollouts (a real change)
// aren't settled yet, so they fall through to the watch as before.
async function settleIfRolloutComplete(
  target: ResolvedDeployTarget,
  manifestInput: ServiceManifestInput,
  rowId: string,
  orgId: OrgId,
  service: ServiceRow,
): Promise<void> {
  try {
    const deployment = await k8s.readDeployment(
      target.client,
      manifestInput.namespace,
      manifestInput.serviceSlug,
    );
    if (!deployment || !k8s.isRolloutSettled(deployment)) return;
    const derived = deriveDeployState(deployment);
    if (!shouldAdvanceDeployStatus(DEPLOY_STATUS.SYNCING, derived.status))
      return;
    const settled = await serviceDeploysRepository.updateStatus(rowId, orgId, {
      status: derived.status,
      statusMessage: derived.message,
    });
    if (settled) void githubStatusService.reportTransition(service, settled);
  } catch (err: unknown) {
    console.warn(
      "[service-deploy] post-apply settle read failed",
      { rowId },
      errorMessage(err),
    );
  }
}

function renderDeployLog(
  input: ServiceManifestInput,
  applied: AppliedManifests,
  elapsedMs: number,
): string {
  const lines: string[] = [];
  lines.push(`Namespace: ${input.namespace}`);
  lines.push("");
  lines.push("Manifests:");
  if (applied.envSecretApplied) {
    const keys = Object.keys(input.envSecret ?? {}).length;
    lines.push(`  - Secret/${input.serviceSlug}-env (${keys} env vars)`);
  }
  lines.push(
    `  - Deployment/${input.serviceSlug} (replicas: ${input.replicas ?? 1})`,
  );
  lines.push(`    image: ${input.imageRef}`);
  lines.push(`    port:  ${input.port}`);
  lines.push(
    `  - Service/${input.serviceSlug} (ClusterIP :80 -> :${input.port})`,
  );
  if (applied.ingressApplied) {
    lines.push(
      `  - Ingress/${input.serviceSlug} -> https://${input.ingress.host}`,
    );
  }
  if (applied.hpaApplied && input.autoscaling) {
    lines.push(
      `  - HPA/${input.serviceSlug} (${input.autoscaling.minReplicas}-${input.autoscaling.maxReplicas} replicas @ ${input.autoscaling.targetCpuPercent}% CPU)`,
    );
  }
  if (applied.pdbApplied && input.pdb) {
    lines.push(
      `  - PDB/${input.serviceSlug} (minAvailable: ${input.pdb.minAvailable})`,
    );
  }
  if (applied.scaleToZeroApplied) {
    lines.push(
      `  - HTTPScaledObject/${input.serviceSlug} (scale-to-zero via KEDA; wakes on request)`,
    );
  }
  lines.push("");
  lines.push(`SSA accepted in ${elapsedMs}ms`);
  lines.push("");
  lines.push("Next: Pod scheduling + image pull. Watch the Run step.");
  return lines.join("\n");
}
