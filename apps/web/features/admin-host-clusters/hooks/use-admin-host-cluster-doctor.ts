import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hostClustersApi, hostClustersKeys } from "../api";

export function useAdminHostClusterDoctor(hostClusterId: string) {
  return useQuery({
    queryKey: hostClustersKeys.doctor(hostClusterId),
    queryFn: () => hostClustersApi.doctor(hostClusterId),
    refetchOnWindowFocus: false,
  });
}

export function useRemediateAdminHostCluster(hostClusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => hostClustersApi.remediate(hostClusterId),
    onSuccess: (res) => {
      qc.setQueryData(hostClustersKeys.doctor(hostClusterId), res.report);
      qc.invalidateQueries({
        queryKey: hostClustersKeys.health(hostClusterId),
      });
      qc.invalidateQueries({
        queryKey: hostClustersKeys.addons(hostClusterId),
      });
    },
  });
}
