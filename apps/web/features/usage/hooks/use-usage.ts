import type { WorkspaceUsage } from "@aliturki/stackberth-common/schemas";
import { useQuery } from "@tanstack/react-query";
import { usageApi, usageKeys } from "../api";

export function useUsage(initialData?: WorkspaceUsage) {
  return useQuery({
    queryKey: usageKeys.workspace,
    queryFn: () => usageApi.get(),
    initialData,
    staleTime: 30_000,
  });
}
