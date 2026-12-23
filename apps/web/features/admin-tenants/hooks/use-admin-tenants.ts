import type {
  CreateTenantInput,
  UpdateTenantInput,
} from "@aliturki/stackberth-common/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tenantsApi, tenantsKeys } from "../api";

export function useAdminTenants() {
  return useQuery({
    queryKey: tenantsKeys.list(),
    queryFn: () => tenantsApi.list(),
  });
}

export function useAdminTenant(id: string | null) {
  return useQuery({
    queryKey: tenantsKeys.byId(id ?? ""),
    queryFn: () => tenantsApi.byId(id ?? ""),
    enabled: !!id,
  });
}

export function useCreateAdminTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTenantInput) => tenantsApi.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: tenantsKeys.all }),
  });
}

export function useUpdateAdminTenant(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateTenantInput) => tenantsApi.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: tenantsKeys.all }),
  });
}

export function useDeleteAdminTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => tenantsApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: tenantsKeys.all }),
  });
}

export function useSyncAdminTenantDomain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => tenantsApi.syncDomain(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: tenantsKeys.all }),
  });
}
