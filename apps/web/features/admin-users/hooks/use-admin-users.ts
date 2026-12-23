import type { PlatformRole } from "@aliturki/stackberth-common/constants";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminUsersApi, adminUsersKeys } from "../api";

export function useAdminUsers() {
  return useQuery({
    queryKey: adminUsersKeys.list(),
    queryFn: () => adminUsersApi.list(),
    refetchOnWindowFocus: false,
  });
}

export function useSetUserRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { userId: string; role: PlatformRole }) =>
      adminUsersApi.setRole(input.userId, input.role),
    onSuccess: () => qc.invalidateQueries({ queryKey: adminUsersKeys.all }),
  });
}
