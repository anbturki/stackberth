import { useQuery } from "@tanstack/react-query";
import { listGithubInstallations } from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";
import { servicesApi, servicesKeys } from "../api";

export function useGithubInstallations() {
  return useQuery({
    queryKey: ["github", "installations"] as const,
    queryFn: () => unwrapApi(listGithubInstallations()),
    staleTime: 60_000,
  });
}

export function useInstallationRepos(installationId: string | null) {
  return useQuery({
    queryKey: servicesKeys.installationRepos(installationId ?? ""),
    queryFn: () => servicesApi.installationRepos(installationId ?? ""),
    enabled: !!installationId,
  });
}

export function useRepoBranches(
  installationId: string | null,
  ownerRepo: string | null,
) {
  const [owner, repo] = (ownerRepo ?? "").split("/");
  return useQuery({
    queryKey: servicesKeys.repoBranches(
      installationId ?? "",
      owner ?? "",
      repo ?? "",
    ),
    queryFn: () =>
      servicesApi.repoBranches(installationId ?? "", owner ?? "", repo ?? ""),
    enabled: !!installationId && !!owner && !!repo,
  });
}

export function useRepoTree(
  installationId: string | null,
  ownerRepo: string | null,
  ref: string | null,
) {
  const [owner, repo] = (ownerRepo ?? "").split("/");
  const enabled = !!installationId && !!owner && !!repo && !!ref;
  return useQuery({
    queryKey: servicesKeys.repoTree(installationId ?? "", {
      owner: owner ?? "",
      repo: repo ?? "",
      ref: ref ?? "",
    }),
    queryFn: () =>
      servicesApi.repoTree(installationId ?? "", {
        owner: owner ?? "",
        repo: repo ?? "",
        ref: ref ?? "",
      }),
    enabled,
    staleTime: 60_000,
  });
}

export function useDockerfileProbe(args: {
  installationId: string | null;
  ownerRepo: string | null;
  ref: string | null;
  path: string;
}) {
  const [owner, repo] = (args.ownerRepo ?? "").split("/");
  const enabled = !!args.installationId && !!owner && !!repo && !!args.ref;
  return useQuery({
    queryKey: servicesKeys.dockerfileProbe(args.installationId ?? "", {
      owner: owner ?? "",
      repo: repo ?? "",
      path: args.path,
      ref: args.ref ?? "",
    }),
    queryFn: () =>
      servicesApi.dockerfileProbe(args.installationId ?? "", {
        owner: owner ?? "",
        repo: repo ?? "",
        path: args.path,
        ref: args.ref ?? "",
      }),
    enabled,
  });
}
