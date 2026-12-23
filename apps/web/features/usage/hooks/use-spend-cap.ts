import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usageApi, usageKeys } from "../api";

export function useSetSpendCap() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: usageApi.setSpendCap,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usageKeys.all }),
  });
}

export function useRemoveSpendCap() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: usageApi.removeSpendCap,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usageKeys.all }),
  });
}
