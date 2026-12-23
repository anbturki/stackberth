"use client";

import { AlertTriangle, ArrowLeft, FolderGit2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ErrorState } from "@/components/error-state";
import { EmptyState } from "@/components/page/empty-state";
import { useSourceFile, useSourceTree } from "../api";
import { FileTree } from "./file-tree";
import { FileViewer } from "./file-viewer";
import { SourceBrowserSkeleton } from "./source-browser-skeleton";

// Full-bleed source browser: its own page (no project rail, no centered
// container) so the tree and the viewer own the whole viewport below the
// toolbar.
export function SourceView({
  serviceId,
  serviceName,
  repoFullName,
  defaultBranch,
  projectSlug,
}: {
  serviceId: string;
  serviceName: string;
  repoFullName: string | null;
  defaultBranch: string | null;
  projectSlug: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const hasRepo = !!repoFullName;
  const tree = useSourceTree(serviceId);
  const file = useSourceFile(serviceId, selected);

  return (
    <div className="flex min-h-0 flex-1 px-6">
      <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col">
        <header className="flex h-11 shrink-0 items-center gap-3 border-b">
          <Link
            href={`/${projectSlug}`}
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-[12px] transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            {serviceName}
          </Link>
          {repoFullName ? (
            <span className="text-muted-foreground mono truncate text-[11.5px]">
              {repoFullName}
              {defaultBranch ? `@${defaultBranch}` : ""}
            </span>
          ) : null}
          {tree.data?.truncated ? (
            <span className="text-muted-foreground ml-auto inline-flex items-center gap-1.5 text-[11.5px]">
              <AlertTriangle className="size-3.5 shrink-0" />
              Too large to list in full; some files are hidden
            </span>
          ) : null}
        </header>

        <SourceBody
          hasRepo={hasRepo}
          tree={tree}
          file={file}
          selected={selected}
          onSelect={setSelected}
        />
      </div>
    </div>
  );
}

function SourceBody({
  hasRepo,
  tree,
  file,
  selected,
  onSelect,
}: {
  hasRepo: boolean;
  tree: ReturnType<typeof useSourceTree>;
  file: ReturnType<typeof useSourceFile>;
  selected: string | null;
  onSelect: (path: string) => void;
}) {
  if (!hasRepo) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <EmptyState
          icon={FolderGit2}
          title="No repository connected"
          description="This app builds from an uploaded archive, so there is no source to browse."
        />
      </div>
    );
  }

  if (tree.isLoading) {
    return <SourceBrowserSkeleton />;
  }

  if (tree.error || !tree.data) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <ErrorState
          title="Could not load this app's source"
          error={tree.error}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="w-64 shrink-0 overflow-auto border-r py-1">
        <FileTree
          nodes={tree.data.nodes}
          selected={selected}
          onSelect={onSelect}
        />
      </div>
      <div className="min-h-0 min-w-0 flex-1">
        <FileViewer file={file.data} isLoading={file.isLoading} />
      </div>
    </div>
  );
}
