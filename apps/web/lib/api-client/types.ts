// Friendly type aliases for the data side of each endpoint. Components import
// these instead of reaching into Treaty.Data directly:
//
//   import type { ListCredentials } from "@/lib/api-client";
//   function Grid({ data }: { data: ListCredentials }) { ... }

import type { Treaty } from "@elysiajs/eden";
import type * as endpoints from "./endpoints";

export type GetHealth = Treaty.Data<typeof endpoints.getHealth>;

export type ListCredentials = Treaty.Data<typeof endpoints.listCredentials>;
export type CreateCredential = Treaty.Data<typeof endpoints.createCredential>;
export type DeleteCredential = Treaty.Data<typeof endpoints.deleteCredential>;

export type ListClusters = Treaty.Data<typeof endpoints.listClusters>;
export type GetCluster = Treaty.Data<typeof endpoints.getCluster>;
export type CreateClusterResponse = Treaty.Data<typeof endpoints.createCluster>;

export type ListAdminClusters = Treaty.Data<typeof endpoints.listAdminClusters>;
export type GetAdminCluster = Treaty.Data<typeof endpoints.getAdminCluster>;
export type ListAdminWorkloads = Treaty.Data<
  typeof endpoints.listAdminWorkloads
>;

export type ListAdminTenants = Treaty.Data<typeof endpoints.listAdminTenants>;
export type GetAdminTenant = Treaty.Data<typeof endpoints.getAdminTenant>;

export type ListAdminHostClusters = Treaty.Data<
  typeof endpoints.listAdminHostClusters
>;
export type GetAdminHostCluster = Treaty.Data<
  typeof endpoints.getAdminHostCluster
>;
export type CreateAdminHostClusterResponse = Treaty.Data<
  typeof endpoints.createAdminHostCluster
>;

export type GetAdminDeviceAuthByCode = Treaty.Data<
  typeof endpoints.getAdminDeviceAuthByCode
>;

export type ListGithubInstallations = Treaty.Data<
  typeof endpoints.listGithubInstallations
>;
export type ListAdminGithubInstallations = Treaty.Data<
  typeof endpoints.listAdminGithubInstallations
>;
export type ListInstallationRepos = Treaty.Data<
  typeof endpoints.listInstallationRepos
>;
export type ListRepoBranches = Treaty.Data<typeof endpoints.listRepoBranches>;

export type ListProjects = Treaty.Data<typeof endpoints.listProjects>;
export type ListProjectOptions = Treaty.Data<
  typeof endpoints.listProjectOptions
>;
export type GetProject = Treaty.Data<typeof endpoints.getProject>;
export type GetProjectBySlug = Treaty.Data<typeof endpoints.getProjectBySlug>;
export type CreateProjectResponse = Treaty.Data<typeof endpoints.createProject>;
export type ListProjectEnvironments = Treaty.Data<
  typeof endpoints.listProjectEnvironments
>;

export type ListServices = Treaty.Data<typeof endpoints.listServices>;
export type GetService = Treaty.Data<typeof endpoints.getService>;
export type CreateServiceResponse = Treaty.Data<typeof endpoints.createService>;
export type DeployServiceResponse = Treaty.Data<typeof endpoints.deployService>;
export type ListServiceBuilds = Treaty.Data<typeof endpoints.listServiceBuilds>;
export type GetBuild = Treaty.Data<typeof endpoints.getBuild>;
export type ListBuildSteps = Treaty.Data<typeof endpoints.listBuildSteps>;
export type GetBuildStepLog = Treaty.Data<typeof endpoints.getBuildStepLog>;
export type CancelBuildResponse = Treaty.Data<typeof endpoints.cancelBuild>;

export type ListTemplates = Treaty.Data<typeof endpoints.listTemplates>;
export type GetTemplate = Treaty.Data<typeof endpoints.getTemplate>;
export type ListTemplateVersions = Treaty.Data<
  typeof endpoints.listTemplateVersions
>;
export type ListTemplateInstances = Treaty.Data<
  typeof endpoints.listTemplateInstances
>;
export type GetTemplateInstance = Treaty.Data<
  typeof endpoints.getTemplateInstance
>;

export interface ApiErrorResponse {
  code: string;
  details?: Array<{ field: string; message: string }>;
}

export class ApiError extends Error {
  code: string;
  details?: Array<{ field: string; message: string }>;

  constructor(response: ApiErrorResponse) {
    super(response.code);
    this.name = "ApiError";
    this.code = response.code;
    this.details = response.details;
  }
}
