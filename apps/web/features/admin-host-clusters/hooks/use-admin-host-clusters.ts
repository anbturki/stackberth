import type { CreateHostClusterInput } from "@aliturki/stackberth-common/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hostClustersApi, hostClustersKeys } from "../api";

export function useAdminHostClusters() {
  return useQuery({
    queryKey: hostClustersKeys.list(),
    queryFn: () => hostClustersApi.list(),
  });
}

export function useCreateAdminHostCluster() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateHostClusterInput) => hostClustersApi.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: hostClustersKeys.all }),
  });
}

export function useDeleteAdminHostCluster() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => hostClustersApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: hostClustersKeys.all }),
  });
}
