import type { CreateTemplateInstanceInput } from "@aliturki/stackberth-common/schemas";
import {
  createTemplateInstance,
  type ListProjectOptions,
  listProjectOptions,
  listTemplateVersions,
} from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";

export type ProjectOption = NonNullable<ListProjectOptions>[number];

export const projectsKeys = {
  all: ["projects"] as const,
  options: ["projects", "options"] as const,
  templateVersions: (templateId: string) =>
    ["templates", templateId, "versions"] as const,
} as const;

export const projectsApi = {
  options: () => unwrapApi(listProjectOptions()) as Promise<ProjectOption[]>,
  templateVersions: (templateId: string) =>
    unwrapApi(listTemplateVersions(templateId)),
  createTemplateInstance: (body: CreateTemplateInstanceInput) =>
    unwrapApi(createTemplateInstance(body)),
} as const;
