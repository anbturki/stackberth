import type {
  CreateTenantInput,
  UpdateTenantInput,
} from "@aliturki/stackberth-common/schemas";
import {
  createAdminTenant,
  deleteAdminTenant,
  getAdminTenant,
  listAdminTenants,
  syncAdminTenantDomain,
  updateAdminTenant,
} from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";

export const tenantsKeys = {
  all: ["admin", "tenants"] as const,
  list: () => [...tenantsKeys.all, "list"] as const,
  byId: (id: string) => [...tenantsKeys.all, "byId", id] as const,
} as const;

export const tenantsApi = {
  list: () => unwrapApi(listAdminTenants()),
  byId: (id: string) => unwrapApi(getAdminTenant(id)),
  create: (body: CreateTenantInput) => unwrapApi(createAdminTenant(body)),
  update: (id: string, body: UpdateTenantInput) =>
    unwrapApi(updateAdminTenant(id, body)),
  remove: (id: string) => unwrapApi(deleteAdminTenant(id)),
  syncDomain: (id: string) => unwrapApi(syncAdminTenantDomain(id)),
} as const;
