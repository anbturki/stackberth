import { SERVICE_CUSTOM_DOMAIN_STATUS } from "@aliturki/stackberth-common/constants";
import { type Query, useQuery } from "@tanstack/react-query";
import {
  type CustomDomainStatusResult,
  servicesApi,
  servicesKeys,
} from "../api";

const TERMINAL = [
  SERVICE_CUSTOM_DOMAIN_STATUS.ACTIVE,
  SERVICE_CUSTOM_DOMAIN_STATUS.ERROR,
] as const;

const BASE_POLL_MS = 4_000;
const MAX_POLL_MS = 30_000;

function isTerminal(status: CustomDomainStatusResult["status"]): boolean {
  return TERMINAL.some((t) => t === status);
}

// Poll while the domain is still being set up; back off from 4s toward 30s so
// a slow customer-side DNS change doesn't hammer the endpoint, and stop once
// the domain is live or has failed.
function nextInterval(query: Query<CustomDomainStatusResult>): number | false {
  const status = query.state.data?.status ?? null;
  if (isTerminal(status)) return false;
  const attempts = query.state.dataUpdateCount;
  return Math.min(BASE_POLL_MS * 2 ** attempts, MAX_POLL_MS);
}

export function useCustomDomainStatus(serviceId: string, enabled: boolean) {
  return useQuery({
    queryKey: servicesKeys.customDomain(serviceId),
    queryFn: () => servicesApi.customDomainStatus(serviceId),
    enabled,
    refetchInterval: nextInterval,
    refetchIntervalInBackground: false,
  });
}
