import { useMutation, useQueryClient } from "@tanstack/react-query";
import { servicesApi, servicesKeys } from "../api";

function useInvalidateCustomDomain(serviceId: string) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: servicesKeys.detail(serviceId) });
    qc.invalidateQueries({ queryKey: servicesKeys.customDomain(serviceId) });
  };
}

export function useAttachCustomDomain(serviceId: string) {
  const invalidate = useInvalidateCustomDomain(serviceId);
  return useMutation({
    mutationFn: (domain: string) =>
      servicesApi.attachCustomDomain(serviceId, domain),
    onSuccess: invalidate,
  });
}

export function useRemoveCustomDomain(serviceId: string) {
  const invalidate = useInvalidateCustomDomain(serviceId);
  return useMutation({
    mutationFn: () => servicesApi.removeCustomDomain(serviceId),
    onSuccess: invalidate,
  });
}
