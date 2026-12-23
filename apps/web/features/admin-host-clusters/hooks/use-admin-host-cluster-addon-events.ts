import { useQuery } from "@tanstack/react-query";
import { hostClustersApi, hostClustersKeys } from "../api";

const POLL_INTERVAL_MS = 2_000;

// Poll while the addon row is still installing/uninstalling; stop once the
// final terminal stage event (`done` for install, `delete-namespace` for
// uninstall) lands or 5 min of no new events passes.
export function useAdminHostClusterAddonEvents(
  hostClusterId: string,
  addonId: string,
  active: boolean,
) {
  return useQuery({
    queryKey: hostClustersKeys.addonEvents(hostClusterId, addonId),
    queryFn: () => hostClustersApi.addonEvents(hostClusterId, addonId),
    enabled: active,
    refetchInterval: active ? POLL_INTERVAL_MS : false,
  });
}
