import type {
  BulkPasteEnvironmentEnvVarsInput,
  BulkPasteProjectEnvVarsInput,
  EnvironmentEnvVar,
  ProjectEnvVar,
  PutEnvironmentEnvVarsInput,
  PutProjectEnvVarsInput,
} from "@aliturki/stackberth-common/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bulkPasteEnvironmentEnvVars,
  bulkPasteProjectEnvVars,
  listEnvironmentEnvVars,
  listProjectEnvVars,
  putEnvironmentEnvVars,
  putProjectEnvVars,
} from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";

// Project scope
export const projectEnvVarKeys = {
  base: (projectId: string) => ["project-env-vars", projectId] as const,
  list: (projectId: string, reveal: boolean) =>
    [...projectEnvVarKeys.base(projectId), "list", reveal] as const,
} as const;

export function useProjectEnvVarsQuery(projectId: string, reveal: boolean) {
  return useQuery({
    queryKey: projectEnvVarKeys.list(projectId, reveal),
    queryFn: () =>
      unwrapApi(listProjectEnvVars(projectId, { reveal })) as Promise<
        ProjectEnvVar[]
      >,
  });
}

export function usePutProjectEnvVars(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PutProjectEnvVarsInput) =>
      unwrapApi(putProjectEnvVars(projectId, body)),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: projectEnvVarKeys.base(projectId) }),
  });
}

export function useBulkPasteProjectEnvVars(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkPasteProjectEnvVarsInput) =>
      unwrapApi(bulkPasteProjectEnvVars(projectId, body)),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: projectEnvVarKeys.base(projectId) }),
  });
}

// Environment scope
export const environmentEnvVarKeys = {
  base: (envId: string) => ["environment-env-vars", envId] as const,
  list: (envId: string, reveal: boolean) =>
    [...environmentEnvVarKeys.base(envId), "list", reveal] as const,
} as const;

export function useEnvironmentEnvVarsQuery(envId: string, reveal: boolean) {
  return useQuery({
    queryKey: environmentEnvVarKeys.list(envId, reveal),
    queryFn: () =>
      unwrapApi(listEnvironmentEnvVars(envId, { reveal })) as Promise<
        EnvironmentEnvVar[]
      >,
  });
}

export function usePutEnvironmentEnvVars(envId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PutEnvironmentEnvVarsInput) =>
      unwrapApi(putEnvironmentEnvVars(envId, body)),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: environmentEnvVarKeys.base(envId) }),
  });
}

export function useBulkPasteEnvironmentEnvVars(envId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkPasteEnvironmentEnvVarsInput) =>
      unwrapApi(bulkPasteEnvironmentEnvVars(envId, body)),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: environmentEnvVarKeys.base(envId) }),
  });
}
