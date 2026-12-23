import type {
  CreateHostClusterInput,
  InstallAddonInput,
  UpdateHostClusterInput,
} from "@aliturki/stackberth-common/schemas";
import { api } from "../client";
import { type FetchOptions, withHeaders } from "./_helpers";

export const listAdminHostClusters = (options?: FetchOptions) =>
  api.api.admin["host-clusters"].get(withHeaders(options));

export const getAdminHostCluster = (id: string, options?: FetchOptions) =>
  api.api.admin["host-clusters"]({ id }).get(withHeaders(options));

export const createAdminHostCluster = (
  body: CreateHostClusterInput,
  options?: FetchOptions,
) => api.api.admin["host-clusters"].post(body, withHeaders(options));

export const updateAdminHostCluster = (
  id: string,
  body: UpdateHostClusterInput,
  options?: FetchOptions,
) => api.api.admin["host-clusters"]({ id }).patch(body, withHeaders(options));

export const reconcileAdminHostClusterCapacity = (
  id: string,
  body: { dryRun: boolean },
  options?: FetchOptions,
) =>
  api.api.admin["host-clusters"]({ id })["reconcile-capacity"].post(
    body,
    withHeaders(options),
  );

export const deleteAdminHostCluster = (id: string, options?: FetchOptions) =>
  api.api.admin["host-clusters"]({ id }).delete(
    undefined,
    withHeaders(options),
  );

export const deleteAdminHostClusterNode = (
  hostId: string,
  nodeId: string,
  options?: FetchOptions,
) =>
  api.api.admin["host-clusters"]({ id: hostId })
    .nodes({ nodeId })
    .delete(undefined, withHeaders(options));

export const bootstrapAdminHostCluster = (id: string, options?: FetchOptions) =>
  api.api.admin["host-clusters"]({ id }).bootstrap.post(
    undefined,
    withHeaders(options),
  );

export const issueAdminHostClusterJoinKey = (
  id: string,
  options?: FetchOptions,
) =>
  api.api.admin["host-clusters"]({ id })["join-key"].post(
    undefined,
    withHeaders(options),
  );

export const listAdminHostClusterEvents = (
  id: string,
  options?: FetchOptions,
) => api.api.admin["host-clusters"]({ id }).events.get(withHeaders(options));

export const listAdminHostClusterNodes = (id: string, options?: FetchOptions) =>
  api.api.admin["host-clusters"]({ id }).nodes.get(withHeaders(options));

export const getAdminHostClusterHealth = (id: string, options?: FetchOptions) =>
  api.api.admin["host-clusters"]({ id }).health.get(withHeaders(options));

export const getAdminHostClusterDoctor = (id: string, options?: FetchOptions) =>
  api.api.admin["host-clusters"]({ id }).doctor.get(withHeaders(options));

export const remediateAdminHostCluster = (id: string, options?: FetchOptions) =>
  api.api.admin["host-clusters"]({ id }).doctor.remediate.post(
    undefined,
    withHeaders(options),
  );

export const listAdminHostClusterAddons = (
  id: string,
  options?: FetchOptions,
) => api.api.admin["host-clusters"]({ id }).addons.get(withHeaders(options));

export const installAdminHostClusterAddon = (
  id: string,
  body: InstallAddonInput,
  options?: FetchOptions,
) =>
  api.api.admin["host-clusters"]({ id }).addons.post(
    body,
    withHeaders(options),
  );

export const installRecommendedAdminHostClusterAddons = (
  id: string,
  options?: FetchOptions,
) =>
  api.api.admin["host-clusters"]({ id }).addons["install-recommended"].post(
    undefined,
    withHeaders(options),
  );

export const uninstallAdminHostClusterAddon = (
  hostId: string,
  addonId: string,
  options?: FetchOptions,
) =>
  api.api.admin["host-clusters"]({ id: hostId })
    .addons({ addonId })
    .delete(undefined, withHeaders(options));

export const listAdminHostClusterAddonEvents = (
  hostId: string,
  addonId: string,
  options?: FetchOptions,
) =>
  api.api.admin["host-clusters"]({ id: hostId })
    .addons({ addonId })
    .events.get(withHeaders(options));
