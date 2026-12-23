import type { CreateTemplateInstanceInput } from "@aliturki/stackberth-common/schemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { projectsApi, projectsKeys } from "../api";

export function useTemplateVersions(templateId: string | null) {
  return useQuery({
    queryKey: projectsKeys.templateVersions(templateId ?? ""),
    queryFn: () => projectsApi.templateVersions(templateId ?? ""),
    enabled: !!templateId,
  });
}

export function useCreateTemplateInstance() {
  return useMutation({
    mutationFn: (body: CreateTemplateInstanceInput) =>
      projectsApi.createTemplateInstance(body),
  });
}
