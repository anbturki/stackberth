import type {
  BulkPasteServiceEnvVarsInput,
  PutServiceEnvVarsInput,
} from "@aliturki/stackberth-common/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BulkPasteResult } from "@/features/env-vars/components/env-vars-editor";
import { servicesApi, servicesKeys } from "../api";

export function useEnvVarsQuery(
  serviceId: string,
  reveal: boolean,
  environmentId: string | undefined,
) {
  return useQuery({
    queryKey: servicesKeys.envVars(serviceId, reveal, environmentId),
    queryFn: () => servicesApi.envVars(serviceId, reveal, environmentId),
  });
}

export function usePutEnvVars(serviceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PutServiceEnvVarsInput) =>
      servicesApi.putEnvVars(serviceId, body),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: servicesKeys.envVarsBase(serviceId) }),
  });
}

export function useBulkPasteEnvVars(serviceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      body: BulkPasteServiceEnvVarsInput,
    ): Promise<BulkPasteResult> =>
      servicesApi.bulkPasteEnvVars(serviceId, body),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: servicesKeys.envVarsBase(serviceId) }),
  });
}
