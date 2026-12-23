import type {
  BulkPasteServiceEnvVarsInput,
  PutServiceEnvVarsInput,
  ServiceEnvVar,
} from "@aliturki/stackberth-common/schemas";
import { useQuery } from "@tanstack/react-query";
import {
  api,
  bulkPasteServiceEnvVars,
  getService,
  getServiceInstanceStatus,
  listInstallationRepos,
  listRepoBranches,
  listRepoTree,
  listServiceEnvVars,
  probeRepoFile,
  putServiceEnvVars,
} from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";
import type { EnrichedService } from "./types";

export const servicesKeys = {
  all: ["services"] as const,
  detail: (serviceId: string) =>
    [...servicesKeys.all, serviceId, "detail"] as const,
  instanceStatus: (serviceId: string) =>
    [...servicesKeys.all, serviceId, "instance-status"] as const,
  customDomain: (serviceId: string) =>
    [...servicesKeys.all, serviceId, "custom-domain"] as const,
  envVarsBase: (serviceId: string) =>
    [...servicesKeys.all, serviceId, "env-vars"] as const,
  envVars: (
    serviceId: string,
    reveal: boolean,
    environmentId: string | undefined,
  ) =>
    [
      ...servicesKeys.envVarsBase(serviceId),
      { reveal, environmentId: environmentId ?? null },
    ] as const,
  installationRepos: (installationId: string) =>
    ["github", "installations", installationId, "repos"] as const,
  repoBranches: (installationId: string, owner: string, repo: string) =>
    [
      "github",
      "installations",
      installationId,
      "branches",
      owner,
      repo,
    ] as const,
  dockerfileProbe: (
    installationId: string,
    args: { owner: string; repo: string; path: string; ref: string },
  ) =>
    [
      "github",
      "installations",
      installationId,
      "file",
      args.owner,
      args.repo,
      args.ref,
      args.path,
    ] as const,
  repoTree: (
    installationId: string,
    args: { owner: string; repo: string; ref: string },
  ) =>
    [
      "github",
      "installations",
      installationId,
      "tree",
      args.owner,
      args.repo,
      args.ref,
    ] as const,
} as const;

export const servicesApi = {
  instanceStatus: (serviceId: string) =>
    unwrapApi(getServiceInstanceStatus(serviceId)),
  customDomainStatus: (serviceId: string) =>
    unwrapApi(api.api.services({ id: serviceId })["custom-domain"].get()),
  attachCustomDomain: (serviceId: string, domain: string) =>
    unwrapApi(
      api.api.services({ id: serviceId })["custom-domain"].post({ domain }),
    ),
  removeCustomDomain: (serviceId: string) =>
    unwrapApi(api.api.services({ id: serviceId })["custom-domain"].delete()),
  envVars: (
    serviceId: string,
    reveal: boolean,
    environmentId: string | undefined,
  ) =>
    unwrapApi(
      listServiceEnvVars(serviceId, { reveal, environmentId }),
    ) as Promise<ServiceEnvVar[]>,
  putEnvVars: (serviceId: string, body: PutServiceEnvVarsInput) =>
    unwrapApi(putServiceEnvVars(serviceId, body)),
  bulkPasteEnvVars: (serviceId: string, body: BulkPasteServiceEnvVarsInput) =>
    unwrapApi(bulkPasteServiceEnvVars(serviceId, body)),
  installationRepos: (installationId: string) =>
    unwrapApi(listInstallationRepos(installationId)),
  repoBranches: (installationId: string, owner: string, repo: string) =>
    unwrapApi(listRepoBranches(installationId, owner, repo)),
  dockerfileProbe: (
    installationId: string,
    args: { owner: string; repo: string; path: string; ref: string },
  ) => unwrapApi(probeRepoFile(installationId, args)),
  repoTree: (
    installationId: string,
    args: { owner: string; repo: string; ref: string },
  ) => unwrapApi(listRepoTree(installationId, args)),
} as const;

// Inferred straight from the wire contract so the UI never drifts from the
// GET /api/services/:id/custom-domain payload shape.
export type CustomDomainStatusResult = Awaited<
  ReturnType<typeof servicesApi.customDomainStatus>
>;
export type CustomDomainDnsRecord = CustomDomainStatusResult["records"][number];

// Live-refreshing service detail. Backed by GET /api/services/:id which
// already reads live instance state + events on every call
// (see apps/api/src/services/service-runtime.service.ts:getInstanceSnapshot),
// so refetching here is sufficient to surface fresh runtime info without
// any backend changes. Initial data comes from the SSR fetch on the page.
export function useServiceDetail(
  serviceId: string,
  initialData: EnrichedService,
): EnrichedService {
  const query = useQuery({
    queryKey: servicesKeys.detail(serviceId),
    queryFn: () => unwrapApi(getService(serviceId)) as Promise<EnrichedService>,
    initialData,
    // Override the global staleTime/refetchOnWindowFocus from query-provider
    // for this query only - the user expects live runtime state here.
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  return query.data ?? initialData;
}
