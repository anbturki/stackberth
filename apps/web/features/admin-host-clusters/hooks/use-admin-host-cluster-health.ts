import { useQuery } from "@tanstack/react-query";
import { hostClustersApi, hostClustersKeys } from "../api";

const REFETCH_INTERVAL_MS = 30_000;

export function useAdminHostClusterHealth(hostClusterId: string) {
  return useQuery({
    queryKey: hostClustersKeys.health(hostClusterId),
    queryFn: () => hostClustersApi.health(hostClusterId),
    refetchInterval: REFETCH_INTERVAL_MS,
    refetchOnWindowFocus: true,
  });
}
