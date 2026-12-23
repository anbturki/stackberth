import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usageApi, usageKeys } from "../api";

export function useRequestLimitIncrease() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: usageApi.requestLimitIncrease,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usageKeys.all }),
  });
}
