"use client";

import { GitBranch, Loader2, Lock, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { usePlatformName } from "@/components/tenant/tenant-brand-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useGithubInstallations,
  useInstallationRepos,
} from "@/features/services/hooks/use-github";
import { useGithubInstall } from "@/features/services/hooks/use-github-install";
import type { GitSource } from "../types";

const RETURN_PATH = "/new/app?source=github";

interface Props {
  onImport: (git: GitSource) => void;
}

export function RepoPickerPanel({ onImport }: Props) {
  const platform = usePlatformName();
  const { start, connecting } = useGithubInstall(RETURN_PATH);
  const installations = useGithubInstallations();
  const rows = installations.data ?? [];

  const [installationId, setInstallationId] = useState<string | null>(null);
  const activeId = installationId ?? rows[0]?.id ?? null;

  // Keep the selected account valid as installations load / change.
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === activeId)) {
      setInstallationId(rows[0].id);
    }
  }, [rows, activeId]);

  if (installations.isLoading) return <RepoPickerSkeleton />;

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 border border-dashed px-6 py-12 text-center">
        <span className="bg-secondary text-muted-foreground flex size-10 items-center justify-center rounded-md border">
          <GitBranch className="size-5" />
        </span>
        <div className="flex max-w-xs flex-col gap-1">
          <span className="text-[13px] font-medium">
            Connect a GitHub account
          </span>
          <span className="text-muted-foreground text-[11.5px] leading-relaxed">
            Install the {platform} GitHub App on the account or org that owns
            your repo, then pick it here.
          </span>
        </div>
        <Button type="button" size="sm" onClick={start} disabled={connecting}>
          {connecting ? (
            <Loader2 className="mr-1.5 size-3.5 animate-spin" />
          ) : (
            <Plus className="mr-1.5 size-3.5" />
          )}
          {connecting ? "Redirecting..." : "Add GitHub account"}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Select value={activeId ?? undefined} onValueChange={setInstallationId}>
          <SelectTrigger size="sm" className="w-[190px]">
            <SelectValue placeholder="Select account" />
          </SelectTrigger>
          <SelectContent>
            {rows.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.account}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={start}
          disabled={connecting}
        >
          {connecting ? (
            <Loader2 className="mr-1.5 size-3.5 animate-spin" />
          ) : (
            <Plus className="mr-1.5 size-3.5" />
          )}
          Add account
        </Button>
      </div>
      <RepoList installationId={activeId} onImport={onImport} />
    </div>
  );
}

interface RepoListProps {
  installationId: string | null;
  onImport: (git: GitSource) => void;
}

function RepoList({ installationId, onImport }: RepoListProps) {
  const [q, setQ] = useState("");
  const repos = useInstallationRepos(installationId);
  const list = useMemo(() => {
    const all = repos.data ?? [];
    const needle = q.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((r) => r.name.toLowerCase().includes(needle));
  }, [repos.data, q]);

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search repositories..."
          className="h-8 pl-8 text-[13px]"
        />
      </div>
      <div className="flex max-h-72 flex-col divide-y overflow-y-auto border">
        {repos.isLoading ? (
          <RepoRowsSkeleton />
        ) : list.length === 0 ? (
          <div className="text-muted-foreground px-3 py-8 text-center text-[12px]">
            {(repos.data ?? []).length === 0
              ? "No repositories accessible to this account. Adjust the app's repo access on GitHub."
              : "No repositories match your search."}
          </div>
        ) : (
          list.map((r) => (
            <div
              key={r.fullName}
              className="hover:bg-accent/50 flex items-center gap-2 px-3 py-2"
            >
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="truncate text-[13px] font-medium">
                  {r.name}
                </span>
                {r.private ? (
                  <Lock className="text-muted-foreground size-3 shrink-0" />
                ) : null}
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  onImport({
                    installationId: installationId ?? "",
                    repoFullName: r.fullName,
                    repoName: r.name,
                    defaultBranch: r.defaultBranch,
                  })
                }
              >
                Import
              </Button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function RepoPickerSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Skeleton className="h-8 w-[190px]" />
        <Skeleton className="h-8 w-28" />
      </div>
      <Skeleton className="h-8 w-full" />
      <div className="border">
        <RepoRowsSkeleton />
      </div>
    </div>
  );
}

function RepoRowsSkeleton() {
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-2 px-3 py-2">
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-7 w-16" />
        </div>
      ))}
    </>
  );
}
