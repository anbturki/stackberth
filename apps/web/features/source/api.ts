import type {
  SourceFile,
  SourceTree,
} from "@aliturki/stackberth-common/schemas";
import { useQuery } from "@tanstack/react-query";
import { getSourceFile, listSourceFiles } from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";

export const sourceKeys = {
  all: ["source"] as const,
  tree: (serviceId: string, ref: string | undefined) =>
    [...sourceKeys.all, serviceId, "tree", ref ?? "default"] as const,
  file: (serviceId: string, ref: string | undefined, path: string) =>
    [...sourceKeys.all, serviceId, "file", ref ?? "default", path] as const,
} as const;

export const sourceApi = {
  tree: (serviceId: string, ref?: string) =>
    unwrapApi(listSourceFiles(serviceId, { ref })) as Promise<SourceTree>,
  file: (serviceId: string, path: string, ref?: string) =>
    unwrapApi(getSourceFile(serviceId, { path, ref })) as Promise<SourceFile>,
} as const;

export function useSourceTree(serviceId: string, ref?: string) {
  return useQuery({
    queryKey: sourceKeys.tree(serviceId, ref),
    queryFn: () => sourceApi.tree(serviceId, ref),
    staleTime: 60_000,
  });
}

export function useSourceFile(
  serviceId: string,
  path: string | null,
  ref?: string,
) {
  return useQuery({
    queryKey: sourceKeys.file(serviceId, ref, path ?? ""),
    queryFn: () => sourceApi.file(serviceId, path as string, ref),
    enabled: !!path,
    staleTime: 60_000,
  });
}
