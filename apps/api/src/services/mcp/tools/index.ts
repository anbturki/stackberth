import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpContext } from "../context";
import { registerArchiveService } from "./archive-service";
import { registerAttachCustomDomain } from "./attach-custom-domain";
import { registerBootstrapHostCluster } from "./bootstrap-host-cluster";
import { registerBulkPasteEnvVars } from "./bulk-paste-env-vars";
import { registerCancelBuild } from "./cancel-build";
import { registerChangeClusterTier } from "./change-cluster-tier";
import { registerCreateCluster } from "./create-cluster";
import { registerCreateCredential } from "./create-credential";
import { registerCreateEnvironment } from "./create-environment";
import { registerCreateHostCluster } from "./create-host-cluster";
import { registerCreateManagedService } from "./create-managed-service";
import { registerCreateProject } from "./create-project";
import { registerCreateService } from "./create-service";
import { registerCreateTemplate } from "./create-template";
import { registerCreateTenant } from "./create-tenant";
import { registerDeleteCluster } from "./delete-cluster";
import { registerDeleteCredential } from "./delete-credential";
import { registerDeleteEnvironment } from "./delete-environment";
import { registerDeleteManagedService } from "./delete-managed-service";
import { registerDeleteProject } from "./delete-project";
import { registerDeleteService } from "./delete-service";
import { registerDeleteTemplateInstance } from "./delete-template-instance";
import { registerDeleteTenant } from "./delete-tenant";
import { registerDeployService } from "./deploy-service";
import { registerDoctorHostCluster } from "./doctor-host-cluster";
import { registerGetBuild } from "./get-build";
import { registerGetBuildLogs } from "./get-build-logs";
import { registerGetBuildStepLog } from "./get-build-step-log";
import { registerGetCluster } from "./get-cluster";
import { registerGetClusterActivity } from "./get-cluster-activity";
import { registerGetCustomDomain } from "./get-custom-domain";
import { registerGetDeploy } from "./get-deploy";
import { registerGetDeviceAuth } from "./get-device-auth";
import { registerGetGithubInstallUrl } from "./get-github-install-url";
import { registerGetHostCluster } from "./get-host-cluster";
import { registerGetHostClusterReach } from "./get-host-cluster-reach";
import { registerGetManagedService } from "./get-managed-service";
import { registerGetManagedServiceCredentials } from "./get-managed-service-credentials";
import { registerGetProject } from "./get-project";
import { registerGetService } from "./get-service";
import { registerGetServiceLogs } from "./get-service-logs";
import { registerGetServiceMetrics } from "./get-service-metrics";
import { registerGetServiceStatus } from "./get-service-status";
import { registerGetSourceFile } from "./get-source-file";
import { registerGetTemplate } from "./get-template";
import { registerGetTemplateInstance } from "./get-template-instance";
import { registerGetTenant } from "./get-tenant";
import { registerGetUsage } from "./get-usage";
import { registerGetWorkspaceLimits } from "./get-workspace-limits";
import { registerInspectWorkloads } from "./inspect-workloads";
import { registerInstallAddon } from "./install-addon";
import { registerInstallTemplate } from "./install-template";
import { registerIssueDeployToken } from "./issue-deploy-token";
import { registerListBuildSteps } from "./list-build-steps";
import { registerListBuilds } from "./list-builds";
import { registerListClusters } from "./list-clusters";
import { registerListCredentials } from "./list-credentials";
import { registerListDeploys } from "./list-deploys";
import { registerListEnvVars } from "./list-env-vars";
import { registerListEnvironments } from "./list-environments";
import { registerListGithubBranches } from "./list-github-branches";
import { registerListGithubInstallations } from "./list-github-installations";
import { registerListGithubRepos } from "./list-github-repos";
import { registerListHostClusterEvents } from "./list-host-cluster-events";
import { registerListHostClusterNodes } from "./list-host-cluster-nodes";
import { registerListHostClusters } from "./list-host-clusters";
import { registerListManagedServices } from "./list-managed-services";
import { registerListProjects } from "./list-projects";
import { registerListServices } from "./list-services";
import { registerListSourceFiles } from "./list-source-files";
import { registerListTemplateInstances } from "./list-template-instances";
import { registerListTemplateVersions } from "./list-template-versions";
import { registerListTemplates } from "./list-templates";
import { registerListTenants } from "./list-tenants";
import { registerListWorkspaces } from "./list-workspaces";
import { registerProbeService } from "./probe-service";
import { registerProbeTenant } from "./probe-tenant";
import { registerPublishTemplateVersion } from "./publish-template-version";
import { registerReconcileCapacity } from "./reconcile-capacity";
import { registerReconcileSpendCaps } from "./reconcile-spend-caps";
import { registerRedeployService } from "./redeploy-service";
import { registerRemediateHostCluster } from "./remediate-host-cluster";
import { registerRemoveCustomDomain } from "./remove-custom-domain";
import { registerRemoveSpendCap } from "./remove-spend-cap";
import { registerRequestLimitIncrease } from "./request-limit-increase";
import { registerRestartService } from "./restart-service";
import { registerRestoreProject } from "./restore-project";
import { registerRollbackService } from "./rollback-service";
import { registerRotateManagedServicePassword } from "./rotate-managed-service-password";
import { registerSearchDocs } from "./search-docs";
import { registerSelectWorkspace } from "./select-workspace";
import { registerSetEnvVars } from "./set-env-vars";
import { registerSetResourceOverrides } from "./set-resource-overrides";
import { registerSetSpendCap } from "./set-spend-cap";
import { registerSyncTenantDomain } from "./sync-tenant-domain";
import { registerUninstallAddon } from "./uninstall-addon";
import { registerUpdateEnvironment } from "./update-environment";
import { registerUpdateHostCluster } from "./update-host-cluster";
import { registerUpdateManagedService } from "./update-managed-service";
import { registerUpdateProject } from "./update-project";
import { registerUpdateService } from "./update-service";
import { registerUpdateTenant } from "./update-tenant";
import { registerUpgradeTemplateInstance } from "./upgrade-template-instance";
import { registerWhoami } from "./whoami";

// The tool registry: one registrar per file. Adding a tool = a new file + one
// entry here. Each registrar gates its own scope and stays a thin adapter over
// the service layer (no business logic in the mount).
const TOOL_REGISTRARS = [
  registerWhoami,
  registerListWorkspaces,
  registerSelectWorkspace,
  registerGetWorkspaceLimits,
  registerGetUsage,
  registerRequestLimitIncrease,
  registerSetSpendCap,
  registerRemoveSpendCap,
  registerListProjects,
  registerGetProject,
  registerListEnvironments,
  registerCreateProject,
  registerUpdateProject,
  registerDeleteProject,
  registerRestoreProject,
  registerCreateEnvironment,
  registerUpdateEnvironment,
  registerDeleteEnvironment,
  registerListServices,
  registerGetService,
  registerGetServiceStatus,
  registerGetServiceMetrics,
  registerProbeService,
  registerCreateService,
  registerUpdateService,
  registerDeployService,
  registerRedeployService,
  registerRestartService,
  registerRollbackService,
  registerArchiveService,
  registerDeleteService,
  registerAttachCustomDomain,
  registerGetCustomDomain,
  registerRemoveCustomDomain,
  registerIssueDeployToken,
  registerListBuilds,
  registerGetBuild,
  registerListBuildSteps,
  registerCancelBuild,
  registerListDeploys,
  registerGetDeploy,
  registerListEnvVars,
  registerSetEnvVars,
  registerBulkPasteEnvVars,
  registerListManagedServices,
  registerGetManagedService,
  registerCreateManagedService,
  registerUpdateManagedService,
  registerDeleteManagedService,
  registerGetManagedServiceCredentials,
  registerRotateManagedServicePassword,
  registerListClusters,
  registerGetCluster,
  registerCreateCluster,
  registerChangeClusterTier,
  registerDeleteCluster,
  registerListTemplates,
  registerGetTemplate,
  registerListTemplateVersions,
  registerListTemplateInstances,
  registerGetTemplateInstance,
  registerCreateTemplate,
  registerPublishTemplateVersion,
  registerInstallTemplate,
  registerUpgradeTemplateInstance,
  registerDeleteTemplateInstance,
  registerListCredentials,
  registerCreateCredential,
  registerDeleteCredential,
  registerListGithubInstallations,
  registerListGithubRepos,
  registerListGithubBranches,
  registerGetGithubInstallUrl,
  registerGetServiceLogs,
  registerListSourceFiles,
  registerGetSourceFile,
  registerGetBuildStepLog,
  registerGetBuildLogs,
  registerGetClusterActivity,
  registerSearchDocs,
  registerListTenants,
  registerGetTenant,
  registerCreateTenant,
  registerUpdateTenant,
  registerDeleteTenant,
  registerSyncTenantDomain,
  registerProbeTenant,
  registerListHostClusters,
  registerGetHostCluster,
  registerGetHostClusterReach,
  registerListHostClusterNodes,
  registerListHostClusterEvents,
  registerCreateHostCluster,
  registerUpdateHostCluster,
  registerBootstrapHostCluster,
  registerInstallAddon,
  registerUninstallAddon,
  registerDoctorHostCluster,
  registerRemediateHostCluster,
  registerReconcileCapacity,
  registerReconcileSpendCaps,
  registerGetDeviceAuth,
  registerInspectWorkloads,
  registerSetResourceOverrides,
] as const;

export function registerAllTools(server: McpServer, ctx: McpContext): void {
  for (const register of TOOL_REGISTRARS) register(server, ctx);
}
