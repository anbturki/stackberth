import { useQuery } from "@tanstack/react-query";
import { servicesApi, servicesKeys } from "../api";

const POLL_MS = 5_000;

export function useInstanceStatus(serviceId: string) {
  return useQuery({
    queryKey: servicesKeys.instanceStatus(serviceId),
    queryFn: () => servicesApi.instanceStatus(serviceId),
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
  });
}
