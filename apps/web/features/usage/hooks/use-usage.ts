import { useQuery } from "@tanstack/react-query";
import type { WorkspaceUsage } from "stackberth-common/schemas";
import { usageApi, usageKeys } from "../api";

export function useUsage(initialData?: WorkspaceUsage) {
  return useQuery({
    queryKey: usageKeys.workspace,
    queryFn: () => usageApi.get(),
    initialData,
    staleTime: 30_000,
  });
}
