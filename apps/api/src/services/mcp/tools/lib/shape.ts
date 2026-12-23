import { resolveNamespacePlanSafe } from "@aliturki/stackberth-common/schemas";
import type {
  BuildJobRow,
  BuildStepRow,
  ClusterRow,
  HostClusterAddonRow,
  HostClusterRow,
  ManagedServiceRow,
  ProviderCredentialRow,
  ServiceDeployRow,
  TemplateInstanceRow,
  TemplateVersionRow,
  TenantRow,
} from "@aliturki/stackberth-db";
import {
  tenantCustomDomainUrl,
  tenantPrimaryUrl,
  tenantSubdomainUrl,
} from "../../../../lib/tenant-url";

// Curated views for the agent surface: drop k8s namespace/job names, jsonb
// deploy spec, build args, and captured log bytes - infra internals or large
// payloads (step logs come from a dedicated log tool).
export function toBuildView(b: BuildJobRow) {
  return {
    id: b.id,
    serviceId: b.serviceId,
    environmentId: b.environmentId,
    status: b.status,
    statusMessage: b.statusMessage,
    sourceKind: b.sourceKind,
    branch: b.branch,
    commitSha: b.commitSha,
    commitMessage: b.commitMessage,
    commitAuthorLogin: b.commitAuthorLogin,
    imageRef: b.imageRef,
    triggeredBy: b.triggeredBy,
    queuedAt: b.queuedAt,
    startedAt: b.startedAt,
    finishedAt: b.finishedAt,
  };
}

export function toDeployView(d: ServiceDeployRow) {
  return {
    id: d.id,
    serviceId: d.serviceId,
    environmentId: d.environmentId,
    status: d.status,
    statusMessage: d.statusMessage,
    commitSha: d.commitSha,
    commitMessage: d.commitMessage,
    commitAuthorLogin: d.commitAuthorLogin,
    triggeredBy: d.triggeredBy,
    createdAt: d.createdAt,
  };
}

export function toBuildStepView(s: BuildStepRow) {
  return {
    id: s.id,
    ordinal: s.ordinal,
    name: s.name,
    status: s.status,
    statusMessage: s.statusMessage,
    startedAt: s.startedAt,
    finishedAt: s.finishedAt,
  };
}

// Log view: unlike toBuildStepView (which drops logBytes), the log tools
// return the captured bytes deliberately - that is the payload.
export function toBuildStepLogView(s: BuildStepRow) {
  return {
    id: s.id,
    ordinal: s.ordinal,
    name: s.name,
    status: s.status,
    logBytes: s.logBytes,
  };
}

// Drops the CNPG/Valkey provisioning `spec` and the password-rotation state
// (both carry namespace + Secret refs); the connection string is never in the
// row and returns only via the write-gated get_managed_service_credentials.
export function toManagedServiceView(m: ManagedServiceRow) {
  return {
    id: m.id,
    kind: m.kind,
    slug: m.slug,
    displayName: m.displayName,
    projectId: m.projectId,
    environmentId: m.environmentId,
    status: m.status,
    statusMessage: m.statusMessage,
    networkScope: m.networkScope,
    envVarKey: m.envVarKey,
    attachToAllServices: m.attachToAllServices,
    attachServiceIds: m.attachServiceIds,
    deletedAt: m.deletedAt,
    createdAt: m.createdAt,
  };
}

// Drops the host namespace, vCluster name, kubeconfig Secret ref, and security
// template revision - all cluster-internal infra the agent must never see.
export function toClusterView(c: ClusterRow) {
  return {
    id: c.id,
    slug: c.slug,
    displayName: c.displayName,
    kind: c.kind,
    tier: c.tier,
    ingressClassName: c.ingressClassName,
    resourceOverrides: c.resourceOverrides,
    status: c.status,
    statusMessage: c.statusMessage,
    createdAt: c.createdAt,
    readyAt: c.readyAt,
  };
}

// Drops the jsonb `spec` (Helm chart coordinates + values templating).
export function toTemplateVersionView(v: TemplateVersionRow) {
  return {
    id: v.id,
    templateId: v.templateId,
    version: v.version,
    deprecatedAt: v.deprecatedAt,
    removedAt: v.removedAt,
    publishedAt: v.publishedAt,
  };
}

// Drops `overrides` and `injectedEnv` (both can carry tenant-pasted secret
// values); the attach contract stays visible.
export function toTemplateInstanceView(i: TemplateInstanceRow) {
  return {
    id: i.id,
    templateId: i.templateId,
    templateVersionId: i.templateVersionId,
    projectId: i.projectId,
    environmentId: i.environmentId,
    slug: i.slug,
    displayName: i.displayName,
    status: i.status,
    statusMessage: i.statusMessage,
    attachToAllServices: i.attachToAllServices,
    attachTargets: i.attachTargets,
    deletedAt: i.deletedAt,
    createdAt: i.createdAt,
  };
}

// Drops the Cloudflare hostname + DNS-record resource ids (provider-internal
// handles the domain-sync service owns); keeps the public hosts, branding, and
// the hostClusterId row ref (the agent cross-navigates to get_host_cluster).
export function toTenantView(t: TenantRow) {
  return {
    id: t.id,
    slug: t.slug,
    displayName: t.displayName,
    logoUrl: t.logoUrl,
    primaryColor: t.primaryColor,
    secondaryColor: t.secondaryColor,
    subdomain: t.subdomain,
    customDomain: t.customDomain,
    customDomainStatus: t.customDomainStatus,
    hostClusterId: t.hostClusterId,
    whiteLabel: t.whiteLabel,
    allowSelfServeSignup: t.allowSelfServeSignup,
    url: tenantPrimaryUrl(t),
    subdomainUrl: tenantSubdomainUrl(t),
    customDomainUrl: tenantCustomDomainUrl(t),
    deletedAt: t.deletedAt,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

// Strict whitelist (NOT serializeHostCluster, which spreads ...row): the host
// cluster row carries six encrypted secret columns (kubeconfig, k3s join token,
// CF tunnel token, Tailscale + operator OAuth secrets, registry storage creds)
// plus provider-internal handles (CF tunnel id, Tailscale tag/client ids, Helm
// registry host/bucket). Only operational, non-secret fields cross to the agent.
export function toHostClusterView(h: HostClusterRow) {
  return {
    id: h.id,
    tenantId: h.tenantId,
    slug: h.slug,
    displayName: h.displayName,
    region: h.region,
    provider: h.provider,
    bootstrapState: h.bootstrapState,
    bootstrapError: h.bootstrapError,
    reachMode: h.reachMode,
    // Independent of reachMode above: reachMode is inbound tenant-app traffic,
    // this is how the console reaches the cluster's API server. An agent
    // diagnosing an unreachable cluster needs to see both.
    apiserverReachMode: h.apiserverReachMode,
    ingressPublicIps: h.ingressPublicIps,
    registryMode: h.registryMode,
    // Metering plan: the tenant's tier + admin overrides (intent) and the
    // resolved namespace envelope (quota + per-container max) the deploy path
    // enforces, so an agent can read a tenant's effective resource limits.
    tier: h.tier,
    resourceOverrides: h.resourceOverrides,
    resolvedPlan: resolveNamespacePlanSafe(h.tier, h.resourceOverrides),
    kubeconfigAttachedAt: h.kubeconfigAttachedAt,
    deletedAt: h.deletedAt,
    createdAt: h.createdAt,
    updatedAt: h.updatedAt,
  };
}

// Drops the Helm release/label, namespace, chart repo/name, active Job name
// (cluster-internal), and valuesJson (can carry tenant-pasted secret values);
// keeps the addon kind, state, chart version, and error for the agent.
export function toHostClusterAddonView(a: HostClusterAddonRow) {
  return {
    id: a.id,
    hostClusterId: a.hostClusterId,
    kind: a.kind,
    state: a.state,
    chartVersion: a.chartVersion,
    errorMessage: a.errorMessage,
    installedAt: a.installedAt,
    deletedAt: a.deletedAt,
    createdAt: a.createdAt,
  };
}

// Metadata only: the encrypted payload is never selected into the row, but this
// whitelist keeps that guarantee even if the row type later gains a column.
export function toCredentialView(c: ProviderCredentialRow) {
  return {
    id: c.id,
    kind: c.kind,
    label: c.label,
    account: c.account,
    authMethod: c.authMethod,
    status: c.status,
    lastUsedAt: c.lastUsedAt,
    createdAt: c.createdAt,
  };
}
