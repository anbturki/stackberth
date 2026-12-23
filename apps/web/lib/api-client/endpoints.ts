// Thin wrappers around treaty endpoints. Each wrapper accepts an optional
// { headers } so server components / server actions can forward the incoming
// Next request headers (cookies) to the api in one shot:
//
//   import { headers } from "next/headers";
//   const reqHeaders = await headers();
//   const { data } = await listCredentials({ headers: reqHeaders });
//
// In client components call without options - the browser ships cookies via
// `credentials: "include"` set in client.ts.

import type {
  BulkPasteEnvironmentEnvVarsInput,
  BulkPasteProjectEnvVarsInput,
  BulkPasteServiceEnvVarsInput,
  CreateClusterInput,
  CreateCredentialInput,
  CreateEnvironmentInput,
  CreateManagedServiceInput,
  CreateProjectInput,
  CreateServiceInput,
  CreateTemplateInput,
  CreateTemplateInstanceInput,
  CreateTemplateVersionInput,
  DeployServiceInput,
  LimitIncreaseRequestInput,
  ListEnvironmentEnvVarsQuery,
  ListManagedServicesQuery,
  ListProjectEnvVarsQuery,
  ListServiceEnvVarsQuery,
  ListTemplateInstancesQuery,
  PutEnvironmentEnvVarsInput,
  PutProjectEnvVarsInput,
  PutServiceEnvVarsInput,
  ResourceOverrides,
  SourceInspectRequest,
  SourceUploadConfirm,
  SourceUploadRequest,
  SpendCapInput,
  UpdateClusterTierInput,
  UpdateEnvironmentInput,
  UpdateManagedServiceInput,
  UpdateProjectInput,
  UpdateServiceInput,
  UpdateTemplateInput,
  UpdateTemplateInstanceInput,
  UpdateTemplateVersionInput,
  UpgradeTemplateInstanceInput,
} from "@aliturki/stackberth-common/schemas";
import { api } from "./client";
import { type FetchOptions, withHeaders } from "./endpoints/_helpers";

export const getHealth = (options?: FetchOptions) =>
  api.health.get({ fetch: withHeaders(options) });

// Workspaces the caller belongs to within the current tenant (active flagged).
// Powers the top-nav workspace switcher.
export const getWorkspaces = (options?: FetchOptions) =>
  api.api.workspaces.get({ fetch: withHeaders(options) });

// Usage page: per-meter used vs limit + status, per-app breakdown, reset window.
export const getWorkspaceUsage = (options?: FetchOptions) =>
  api.api.workspace.usage.get({ fetch: withHeaders(options) });

export const requestLimitIncrease = (
  body: LimitIncreaseRequestInput,
  options?: FetchOptions,
) =>
  api.api.workspace["limit-increase"].post(body, {
    fetch: withHeaders(options),
  });

// Self-imposed spend cap (opt-in) on one meter.
export const setSpendCap = (body: SpendCapInput, options?: FetchOptions) =>
  api.api.workspace["spend-cap"].put(body, { fetch: withHeaders(options) });

export const removeSpendCap = (
  meterKind: SpendCapInput["meterKind"],
  options?: FetchOptions,
) =>
  api.api.workspace["spend-cap"].delete(
    {},
    { query: { meterKind }, fetch: withHeaders(options) },
  );

// Credentials
export const listCredentials = (options?: FetchOptions) =>
  api.api.credentials.get({ fetch: withHeaders(options) });

export const createCredential = (
  body: CreateCredentialInput,
  options?: FetchOptions,
) => api.api.credentials.post(body, { fetch: withHeaders(options) });

export const deleteCredential = (id: string, options?: FetchOptions) =>
  api.api.credentials({ id }).delete(undefined, {
    fetch: withHeaders(options),
  });

// Clusters
export const listClusters = (options?: FetchOptions) =>
  api.api.clusters.get({ fetch: withHeaders(options) });

export const getCluster = (id: string, options?: FetchOptions) =>
  api.api.clusters({ id }).get({ fetch: withHeaders(options) });

export const createCluster = (
  body: CreateClusterInput,
  options?: FetchOptions,
) => api.api.clusters.post(body, { fetch: withHeaders(options) });

export const deleteCluster = (id: string, options?: FetchOptions) =>
  api.api.clusters({ id }).delete(undefined, { fetch: withHeaders(options) });

export const updateClusterTier = (
  id: string,
  body: UpdateClusterTierInput,
  options?: FetchOptions,
) => api.api.clusters({ id }).tier.put(body, { fetch: withHeaders(options) });

export const updateClusterResourceOverrides = (
  id: string,
  resourceOverrides: ResourceOverrides | null,
  options?: FetchOptions,
) =>
  api.api.admin
    .clusters({ id })
    ["resource-overrides"].put(
      { resourceOverrides },
      { fetch: withHeaders(options) },
    );

// Admin (cross-org) wrappers.
export const listAdminClusters = (options?: FetchOptions) =>
  api.api.admin.clusters.get({ fetch: withHeaders(options) });

export const getAdminCluster = (id: string, options?: FetchOptions) =>
  api.api.admin.clusters({ id }).get({ fetch: withHeaders(options) });

export const listAdminWorkloads = (options?: FetchOptions) =>
  api.api.admin.workloads.get({ fetch: withHeaders(options) });

export {
  approveAdminDeviceAuth,
  denyAdminDeviceAuth,
  getAdminDeviceAuthByCode,
} from "./endpoints/admin-device-auth";
export {
  bootstrapAdminHostCluster,
  createAdminHostCluster,
  deleteAdminHostCluster,
  deleteAdminHostClusterNode,
  getAdminHostCluster,
  getAdminHostClusterDoctor,
  getAdminHostClusterHealth,
  installAdminHostClusterAddon,
  installRecommendedAdminHostClusterAddons,
  issueAdminHostClusterJoinKey,
  listAdminHostClusterAddonEvents,
  listAdminHostClusterAddons,
  listAdminHostClusterEvents,
  listAdminHostClusterNodes,
  listAdminHostClusters,
  reconcileAdminHostClusterCapacity,
  remediateAdminHostCluster,
  uninstallAdminHostClusterAddon,
  updateAdminHostCluster,
} from "./endpoints/admin-host-clusters";
export {
  createAdminTenant,
  deleteAdminTenant,
  getAdminTenant,
  listAdminTenants,
  probeAdminTenant,
  syncAdminTenantDomain,
  updateAdminTenant,
} from "./endpoints/admin-tenants";

// GitHub App install + listing.
export const getGithubInstallUrl = (
  clusterId: string,
  options?: FetchOptions,
) =>
  api.api
    .clusters({ id: clusterId })
    .github["install-url"].get({ fetch: withHeaders(options) });

// Org-scoped variant. `redirectPath` brings the user back to the page they
// initiated the install from (must be a same-origin path).
export const getOrgGithubInstallUrl = (
  query: { redirectPath?: string } = {},
  options?: FetchOptions,
) =>
  api.api.integrations.github["install-url"].get({
    query,
    fetch: withHeaders(options),
  });

export const listGithubInstallations = (options?: FetchOptions) =>
  api.api.integrations.github.installations.get({
    fetch: withHeaders(options),
  });

export const revokeGithubInstallation = (id: string, options?: FetchOptions) =>
  api.api.integrations.github.installations({ id }).delete(undefined, {
    fetch: withHeaders(options),
  });

export const listAdminGithubInstallations = (options?: FetchOptions) =>
  api.api.admin.integrations.github.installations.get({
    fetch: withHeaders(options),
  });

// Wizard-side probes.
export const listInstallationRepos = (
  installationId: string,
  options?: FetchOptions,
) =>
  api.api.integrations.github
    .installations({ id: installationId })
    .repos.get({ fetch: withHeaders(options) });

export const listRepoBranches = (
  installationId: string,
  owner: string,
  repo: string,
  options?: FetchOptions,
) =>
  api.api.integrations.github
    .installations({ id: installationId })
    .branches.get({ query: { owner, repo }, fetch: withHeaders(options) });

export const probeRepoFile = (
  installationId: string,
  args: { owner: string; repo: string; path: string; ref: string },
  options?: FetchOptions,
) =>
  api.api.integrations.github
    .installations({ id: installationId })
    .file.get({ query: args, fetch: withHeaders(options) });

export const listRepoTree = (
  installationId: string,
  args: { owner: string; repo: string; ref: string },
  options?: FetchOptions,
) =>
  api.api.integrations.github
    .installations({ id: installationId })
    .tree.get({ query: args, fetch: withHeaders(options) });

// Projects.
export const listProjects = (options?: FetchOptions) =>
  api.api.projects.get({
    query: { deleted: false },
    fetch: withHeaders(options),
  });

// Lightweight {id, slug, displayName} options for a project picker (choosing
// an existing project when creating an app or database).
export const listProjectOptions = (options?: FetchOptions) =>
  api.api.projects.options.get({ fetch: withHeaders(options) });

export const getProject = (id: string, options?: FetchOptions) =>
  api.api.projects({ id }).get({ fetch: withHeaders(options) });

export const getProjectBySlug = (slug: string, options?: FetchOptions) =>
  api.api.projects["by-slug"]({ slug }).get({ fetch: withHeaders(options) });

export const createProject = (
  body: CreateProjectInput,
  options?: FetchOptions,
) => api.api.projects.post(body, { fetch: withHeaders(options) });

// Source uploads. requestSourceUpload returns a presigned PUT the
// browser uses to upload the archive directly to storage; confirmSourceUpload
// verifies it landed within the size limit.
export const requestSourceUpload = (
  body: SourceUploadRequest,
  options?: FetchOptions,
) => api.api["source-uploads"].post(body, { fetch: withHeaders(options) });

export const confirmSourceUpload = (
  body: SourceUploadConfirm,
  options?: FetchOptions,
) =>
  api.api["source-uploads"].confirm.post(body, {
    fetch: withHeaders(options),
  });

// Inspect a confirmed archive: detect the Dockerfile path,
// build context, and EXPOSE port to seed the configure screen.
export const inspectSourceUpload = (
  body: SourceInspectRequest,
  options?: FetchOptions,
) =>
  api.api["source-uploads"].inspect.post(body, {
    fetch: withHeaders(options),
  });

export const updateProject = (
  id: string,
  body: UpdateProjectInput,
  options?: FetchOptions,
) => api.api.projects({ id }).put(body, { fetch: withHeaders(options) });

export const deleteProject = (id: string, options?: FetchOptions) =>
  api.api
    .projects({ id })
    .delete.post(undefined, { fetch: withHeaders(options) });

export const listProjectEnvironments = (id: string, options?: FetchOptions) =>
  api.api.projects({ id }).environments.get({ fetch: withHeaders(options) });

export const createProjectEnvironment = (
  projectId: string,
  body: CreateEnvironmentInput,
  options?: FetchOptions,
) =>
  api.api
    .projects({ id: projectId })
    .environments.post(body, { fetch: withHeaders(options) });

export const updateProjectEnvironment = (
  projectId: string,
  envId: string,
  body: UpdateEnvironmentInput,
  options?: FetchOptions,
) =>
  api.api
    .projects({ id: projectId })
    .environments({ envId })
    .patch(body, { fetch: withHeaders(options) });

export const deleteProjectEnvironment = (
  projectId: string,
  envId: string,
  options?: FetchOptions,
) =>
  api.api
    .projects({ id: projectId })
    .environments({ envId })
    .delete(undefined, { fetch: withHeaders(options) });

// Services (called by the wizard).
export const listServices = (
  query: { projectId: string; slug?: string; includeArchived?: boolean },
  options?: FetchOptions,
) =>
  api.api.services.get({
    query: {
      projectId: query.projectId,
      slug: query.slug,
      includeArchived: query.includeArchived ?? false,
    },
    fetch: withHeaders(options),
  });

export const getService = (id: string, options?: FetchOptions) =>
  api.api.services({ id }).get({ fetch: withHeaders(options) });

export const createService = (
  body: CreateServiceInput,
  options?: FetchOptions,
) => api.api.services.post(body, { fetch: withHeaders(options) });

export const updateService = (
  id: string,
  body: UpdateServiceInput,
  options?: FetchOptions,
) => api.api.services({ id }).put(body, { fetch: withHeaders(options) });

export const archiveService = (id: string, options?: FetchOptions) =>
  api.api
    .services({ id })
    .archive.post(undefined, { fetch: withHeaders(options) });

export const deleteService = (id: string, options?: FetchOptions) =>
  api.api.services({ id }).delete(undefined, { fetch: withHeaders(options) });

// deployService enqueues a build_job and returns that row. Like a
// service_deploy row it exposes `id`, so the existing toast-on-
// success consumers (cluster-detail-tabs) keep working.
export const deployService = (
  id: string,
  body: DeployServiceInput,
  options?: FetchOptions,
) =>
  api.api.services({ id }).deploy.post(body, { fetch: withHeaders(options) });

export const redeployService = (
  id: string,
  body: DeployServiceInput,
  options?: FetchOptions,
) =>
  api.api.services({ id }).redeploy.post(body, { fetch: withHeaders(options) });

export const issueDeployToken = (id: string, options?: FetchOptions) =>
  api.api
    .services({ id })
    ["deploy-token"].post(undefined, { fetch: withHeaders(options) });

export const listSourceFiles = (
  id: string,
  args: { ref?: string } = {},
  options?: FetchOptions,
) =>
  api.api
    .services({ id })
    .source.tree.get({ query: args, fetch: withHeaders(options) });

export const getSourceFile = (
  id: string,
  args: { path: string; ref?: string },
  options?: FetchOptions,
) =>
  api.api
    .services({ id })
    .source.file.get({ query: args, fetch: withHeaders(options) });

export const listServiceBuilds = (id: string, options?: FetchOptions) =>
  api.api.services({ id }).builds.get({ fetch: withHeaders(options) });

export const listServiceDeploys = (id: string, options?: FetchOptions) =>
  api.api.services({ id }).deploys.get({ fetch: withHeaders(options) });

export const getServiceDeploy = (
  id: string,
  deployId: string,
  options?: FetchOptions,
) =>
  api.api
    .services({ id })
    .deploys({ deployId })
    .get({ fetch: withHeaders(options) });

export const getBuild = (id: string, options?: FetchOptions) =>
  api.api.builds({ id }).get({ fetch: withHeaders(options) });

export const listBuildSteps = (id: string, options?: FetchOptions) =>
  api.api.builds({ id }).steps.get({ fetch: withHeaders(options) });

export const getBuildStepLog = (
  buildId: string,
  stepId: string,
  options?: FetchOptions,
) =>
  api.api
    .builds({ id: buildId })
    .steps({ stepId })
    .log.get({ fetch: withHeaders(options) });

// SSE stream URL for a single step's logs. Hand the URL to a native
// EventSource directly; treaty's get() helpers don't model streaming
// responses well. (Combined build output uses /builds/:id/logs instead.)
export const buildStepLogStreamUrl = (buildId: string, stepId: string) =>
  `/api/builds/${buildId}/steps/${stepId}/log-stream`;

// Runtime view (Logs tab).
export const getServiceInstanceStatus = (id: string, options?: FetchOptions) =>
  api.api.services({ id })["instance-status"].get({
    fetch: withHeaders(options),
  });

export const servicePodLogStreamUrl = (id: string) =>
  `/api/services/${id}/log-stream`;

export const cancelBuild = (id: string, options?: FetchOptions) =>
  api.api
    .builds({ id })
    .cancel.post(undefined, { fetch: withHeaders(options) });

export const listServiceEnvVars = (
  id: string,
  query: ListServiceEnvVarsQuery,
  options?: FetchOptions,
) =>
  api.api.services({ id })["env-vars"].get({
    query: {
      reveal: query.reveal ?? false,
      ...(query.environmentId ? { environmentId: query.environmentId } : {}),
    },
    fetch: withHeaders(options),
  });

export const putServiceEnvVars = (
  id: string,
  body: PutServiceEnvVarsInput,
  options?: FetchOptions,
) =>
  api.api
    .services({ id })
    ["env-vars"].put(body, { fetch: withHeaders(options) });

export const bulkPasteServiceEnvVars = (
  id: string,
  body: BulkPasteServiceEnvVarsInput,
  options?: FetchOptions,
) =>
  api.api
    .services({ id })
    ["env-vars"]["bulk-paste"].post(body, { fetch: withHeaders(options) });

// Managed Services
export const listManagedServices = (
  query: ListManagedServicesQuery,
  options?: FetchOptions,
) =>
  api.api["managed-services"].get({
    query,
    fetch: withHeaders(options),
  });

export const getManagedService = (id: string, options?: FetchOptions) =>
  api.api["managed-services"]({ id }).get({ fetch: withHeaders(options) });

export const getManagedServiceCredentials = (
  id: string,
  options?: FetchOptions,
) =>
  api.api["managed-services"]({ id }).credentials.get({
    fetch: withHeaders(options),
  });

export const createManagedService = (
  body: CreateManagedServiceInput,
  options?: FetchOptions,
) => api.api["managed-services"].post(body, { fetch: withHeaders(options) });

export const updateManagedService = (
  id: string,
  body: UpdateManagedServiceInput,
  options?: FetchOptions,
) =>
  api.api["managed-services"]({ id }).patch(body, {
    fetch: withHeaders(options),
  });

export const deleteManagedService = (id: string, options?: FetchOptions) =>
  api.api["managed-services"]({ id }).delete(undefined, {
    fetch: withHeaders(options),
  });

export const rotateManagedServicePassword = (
  id: string,
  options?: FetchOptions,
) =>
  api.api["managed-services"]({ id })["rotate-password"].post(undefined, {
    fetch: withHeaders(options),
  });

// Templates
export const listTemplates = (options?: FetchOptions) =>
  api.api.templates.get({ fetch: withHeaders(options) });

export const getTemplate = (id: string, options?: FetchOptions) =>
  api.api.templates({ id }).get({ fetch: withHeaders(options) });

export const createTemplate = (
  body: CreateTemplateInput,
  options?: FetchOptions,
) => api.api.templates.post(body, { fetch: withHeaders(options) });

export const updateTemplate = (
  id: string,
  body: UpdateTemplateInput,
  options?: FetchOptions,
) => api.api.templates({ id }).patch(body, { fetch: withHeaders(options) });

export const deleteTemplate = (id: string, options?: FetchOptions) =>
  api.api.templates({ id }).delete(undefined, { fetch: withHeaders(options) });

export const listTemplateVersions = (
  templateId: string,
  options?: FetchOptions,
) =>
  api.api.templates({ id: templateId }).versions.get({
    fetch: withHeaders(options),
  });

export const createTemplateVersion = (
  templateId: string,
  body: CreateTemplateVersionInput,
  options?: FetchOptions,
) =>
  api.api.templates({ id: templateId }).versions.post(body, {
    fetch: withHeaders(options),
  });

export const updateTemplateVersion = (
  templateId: string,
  versionId: string,
  body: UpdateTemplateVersionInput,
  options?: FetchOptions,
) =>
  api.api
    .templates({ id: templateId })
    .versions({ versionId })
    .patch(body, { fetch: withHeaders(options) });

// Template instances
export const listTemplateInstances = (
  query: ListTemplateInstancesQuery,
  options?: FetchOptions,
) => api.api["template-instances"].get({ query, fetch: withHeaders(options) });

export const getTemplateInstance = (id: string, options?: FetchOptions) =>
  api.api["template-instances"]({ id }).get({ fetch: withHeaders(options) });

export const createTemplateInstance = (
  body: CreateTemplateInstanceInput,
  options?: FetchOptions,
) => api.api["template-instances"].post(body, { fetch: withHeaders(options) });

export const updateTemplateInstance = (
  id: string,
  body: UpdateTemplateInstanceInput,
  options?: FetchOptions,
) =>
  api.api["template-instances"]({ id }).patch(body, {
    fetch: withHeaders(options),
  });

export const upgradeTemplateInstance = (
  id: string,
  body: UpgradeTemplateInstanceInput,
  options?: FetchOptions,
) =>
  api.api["template-instances"]({ id }).upgrade.post(body, {
    fetch: withHeaders(options),
  });

export const deleteTemplateInstance = (id: string, options?: FetchOptions) =>
  api.api["template-instances"]({ id }).delete(undefined, {
    fetch: withHeaders(options),
  });

// Project-scope env vars
export const listProjectEnvVars = (
  projectId: string,
  query: ListProjectEnvVarsQuery,
  options?: FetchOptions,
) =>
  api.api.projects({ id: projectId })["env-vars"].get({
    query: { reveal: query.reveal ?? false },
    fetch: withHeaders(options),
  });

export const putProjectEnvVars = (
  projectId: string,
  body: PutProjectEnvVarsInput,
  options?: FetchOptions,
) =>
  api.api
    .projects({ id: projectId })
    ["env-vars"].put(body, { fetch: withHeaders(options) });

export const bulkPasteProjectEnvVars = (
  projectId: string,
  body: BulkPasteProjectEnvVarsInput,
  options?: FetchOptions,
) =>
  api.api
    .projects({ id: projectId })
    ["env-vars"]["bulk-paste"].post(body, { fetch: withHeaders(options) });

// Environment-scope env vars
export const listEnvironmentEnvVars = (
  environmentId: string,
  query: ListEnvironmentEnvVarsQuery,
  options?: FetchOptions,
) =>
  api.api.environments({ id: environmentId })["env-vars"].get({
    query: { reveal: query.reveal ?? false },
    fetch: withHeaders(options),
  });

export const putEnvironmentEnvVars = (
  environmentId: string,
  body: PutEnvironmentEnvVarsInput,
  options?: FetchOptions,
) =>
  api.api
    .environments({ id: environmentId })
    ["env-vars"].put(body, { fetch: withHeaders(options) });

export const bulkPasteEnvironmentEnvVars = (
  environmentId: string,
  body: BulkPasteEnvironmentEnvVarsInput,
  options?: FetchOptions,
) =>
  api.api
    .environments({ id: environmentId })
    ["env-vars"]["bulk-paste"].post(body, { fetch: withHeaders(options) });
