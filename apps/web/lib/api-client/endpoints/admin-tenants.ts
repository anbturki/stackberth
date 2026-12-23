import type {
  CreateTenantInput,
  UpdateTenantInput,
} from "@aliturki/stackberth-common/schemas";
import { api } from "../client";
import { type FetchOptions, withHeaders } from "./_helpers";

export const listAdminTenants = (options?: FetchOptions) =>
  api.api.admin.tenants.get(withHeaders(options));

export const getAdminTenant = (id: string, options?: FetchOptions) =>
  api.api.admin.tenants({ id }).get(withHeaders(options));

export const createAdminTenant = (
  body: CreateTenantInput,
  options?: FetchOptions,
) => api.api.admin.tenants.post(body, withHeaders(options));

export const updateAdminTenant = (
  id: string,
  body: UpdateTenantInput,
  options?: FetchOptions,
) => api.api.admin.tenants({ id }).put(body, withHeaders(options));

export const deleteAdminTenant = (id: string, options?: FetchOptions) =>
  api.api.admin.tenants({ id }).delete(undefined, withHeaders(options));

export const syncAdminTenantDomain = (id: string, options?: FetchOptions) =>
  api.api.admin
    .tenants({ id })
    ["sync-domain"].post(undefined, withHeaders(options));

export const probeAdminTenant = (id: string, options?: FetchOptions) =>
  api.api.admin.tenants({ id }).probe.get(withHeaders(options));
