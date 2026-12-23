import { useQuery } from "@tanstack/react-query";
import {
  ADDON_STATE,
  type HostClusterAddonState,
} from "stackberth-common/constants";
import { hostClustersApi, hostClustersKeys } from "../api";

const POLL_INTERVAL_MS = 2_000;
const IN_FLIGHT: ReadonlySet<HostClusterAddonState> = new Set([
  ADDON_STATE.installing,
  ADDON_STATE.uninstalling,
]);

export function useAdminHostClusterAddons(hostClusterId: string) {
  return useQuery({
    queryKey: hostClustersKeys.addons(hostClusterId),
    queryFn: () => hostClustersApi.addons(hostClusterId),
    refetchInterval: (q) => {
      const rows = q.state.data?.rows;
      if (!rows) return false;
      const active = rows.some((r) =>
        IN_FLIGHT.has(r.state as HostClusterAddonState),
      );
      return active ? POLL_INTERVAL_MS : false;
    },
  });
}
