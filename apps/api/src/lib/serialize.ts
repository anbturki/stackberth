import {
  type ProviderCredential,
  resolveNamespacePlanSafe,
  rollupPipelineStatus,
} from "@aliturki/stackberth-common/schemas";
import {
  type BuildJobRow,
  type BuildStepRow,
  buildStepsRepository,
  type ClusterRow,
  type EnvironmentRow,
  type GithubWebhookEventRow,
  type HostClusterAddonRow,
  type HostClusterRow,
  type ManagedServiceRow,
  type ProjectRow,
  type ProviderCredentialRow,
  type ServiceDeployRow,
  type ServiceRow,
  type TemplateInstanceRow,
  type TemplateRow,
  type TemplateVersionRow,
  type TenantRow,
} from "@aliturki/stackberth-db";
import {
  tenantCustomDomainUrl,
  tenantPrimaryUrl,
  tenantSubdomainUrl,
} from "./tenant-url";

export function serializeCredential(
  row: ProviderCredentialRow,
): ProviderCredential {
  return {
    ...row,
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : row.createdAt,
    lastUsedAt:
      row.lastUsedAt instanceof Date
        ? row.lastUsedAt.toISOString()
        : row.lastUsedAt,
  };
}

export function serializeCluster(row: ClusterRow) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    readyAt: row.readyAt?.toISOString() ?? null,
  };
}

export function serializeDeploy(row: ServiceDeployRow) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeProject(row: ProjectRow) {
  return {
    ...row,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeHostClusterAddon(row: HostClusterAddonRow) {
  return {
    ...row,
    installedAt: row.installedAt ? row.installedAt.toISOString() : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Strips the encrypted secret columns; they never appear in API responses.
// `tailscaleOauthClientSecret` plaintext is surfaced only by the POST
// /host-clusters response, wrapping this output one level up.
export function serializeHostCluster(row: HostClusterRow) {
  const {
    tailscaleOauthClientSecretEncryptedB64: _oauthSecret,
    tailscaleOperatorOauthClientSecretEncryptedB64: _operatorSecret,
    kubeconfigEncryptedB64: _kubeconfig,
    cfTunnelTokenEncryptedB64: _cfTunnelToken,
    cfAccessClientSecretEncryptedB64: _cfAccessSecret,
    ...rest
  } = row;
  void _oauthSecret;
  void _operatorSecret;
  void _kubeconfig;
  void _cfTunnelToken;
  void _cfAccessSecret;
  return {
    ...rest,
    // The tier + overrides on the row are the intent; resolvedPlan is the
    // envelope the deploy path actually enforces (quota + per-container max),
    // so an admin sees the effective limits without re-deriving them.
    resolvedPlan: resolveNamespacePlanSafe(row.tier, row.resourceOverrides),
    kubeconfigAttachedAt: row.kubeconfigAttachedAt
      ? row.kubeconfigAttachedAt.toISOString()
      : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeTenant(row: TenantRow) {
  return {
    ...row,
    url: tenantPrimaryUrl(row),
    subdomainUrl: tenantSubdomainUrl(row),
    customDomainUrl: tenantCustomDomainUrl(row),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeEnvironment(row: EnvironmentRow) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeService(row: ServiceRow) {
  // archiveKey is the internal object-storage key; customDomainCfHostnameId is
  // the edge custom-hostname id. Both are internal-only, never sent to clients.
  const {
    archiveKey: _archiveKey,
    customDomainCfHostnameId: _cfHostnameId,
    ...rest
  } = row;
  return {
    ...rest,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeManagedService(row: ManagedServiceRow) {
  return {
    ...row,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeTemplateInstance(row: TemplateInstanceRow) {
  return {
    ...row,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeTemplate(row: TemplateRow) {
  return {
    ...row,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeTemplateVersion(row: TemplateVersionRow) {
  return {
    ...row,
    deprecatedAt: row.deprecatedAt ? row.deprecatedAt.toISOString() : null,
    removedAt: row.removedAt ? row.removedAt.toISOString() : null,
    publishedAt: row.publishedAt.toISOString(),
  };
}

export function serializeBuildJob(row: BuildJobRow) {
  // archiveKey is the internal object-storage key; keep it server-only.
  const { archiveKey: _archiveKey, ...rest } = row;
  return {
    ...rest,
    queuedAt: row.queuedAt.toISOString(),
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}

export function serializeBuildJobWithPipeline(
  row: BuildJobRow,
  steps: ReadonlyArray<{ status: string }>,
) {
  return {
    ...serializeBuildJob(row),
    pipelineStatus: rollupPipelineStatus(row.status, steps),
  };
}

export async function serializeBuildJobsWithPipeline(
  rows: BuildJobRow[],
): Promise<ReturnType<typeof serializeBuildJobWithPipeline>[]> {
  if (rows.length === 0) return [];
  const stepsByBuild = await buildStepsRepository.listByBuildIds(
    rows.map((r) => r.id),
  );
  return rows.map((r) =>
    serializeBuildJobWithPipeline(r, stepsByBuild.get(r.id) ?? []),
  );
}

export function serializeBuildStep(row: BuildStepRow) {
  return {
    ...row,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeWebhookEvent(row: GithubWebhookEventRow) {
  return {
    id: row.id,
    deliveryId: row.deliveryId,
    eventType: row.eventType,
    installationId: row.installationId,
    payload: row.payload,
    receivedAt: row.receivedAt.toISOString(),
    processedAt: row.processedAt ? row.processedAt.toISOString() : null,
    handlerErrors: row.handlerErrors,
  };
}
