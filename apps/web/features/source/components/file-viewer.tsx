"use client";

import {
  SOURCE_FILE_SKIP_REASON,
  type SourceFile,
  type SourceFileSkipReason,
} from "@aliturki/stackberth-common/schemas";
import { FileCode } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { CodeViewer } from "./code-viewer";
import { FileViewerSkeleton } from "./file-viewer-skeleton";

const SKIP_COPY: Record<SourceFileSkipReason, string> = {
  [SOURCE_FILE_SKIP_REASON.BINARY]: "This file is binary and cannot be shown.",
  [SOURCE_FILE_SKIP_REASON.TOO_LARGE]: "This file is too large to show.",
};

export function FileViewer({
  file,
  isLoading,
}: {
  file: SourceFile | undefined;
  isLoading: boolean;
}) {
  if (isLoading) {
    return <FileViewerSkeleton />;
  }

  if (!file) {
    return (
      <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2">
        <FileCode className="size-5" />
        <p className="text-[12px]">Pick a file from the tree to read it.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <span className="mono truncate text-[12px]">{file.path}</span>
        {file.text ? <CopyButton text={file.text} iconOnly /> : null}
      </div>
      {file.skipped ? (
        <p className="text-muted-foreground p-3 text-[12px]">
          {SKIP_COPY[file.skipped]}
        </p>
      ) : (
        <CodeViewer code={file.text ?? ""} path={file.path} />
      )}
    </div>
  );
}
