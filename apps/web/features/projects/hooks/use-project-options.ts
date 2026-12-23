import { useQuery } from "@tanstack/react-query";
import { projectsApi, projectsKeys } from "../api";

export function useProjectOptions() {
  return useQuery({
    queryKey: projectsKeys.options,
    queryFn: () => projectsApi.options(),
    staleTime: 30_000,
  });
}
