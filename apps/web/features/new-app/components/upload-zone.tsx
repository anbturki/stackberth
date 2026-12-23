"use client";

import { FileArchive, FolderUp, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useArchiveUpload } from "../hooks/use-archive-upload";
import type { UploadedSource } from "../types";

interface Props {
  upload?: UploadedSource;
  onUploaded: (u: UploadedSource) => void;
  hint?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function UploadZone({
  upload,
  onUploaded,
  hint = "deploys straight to a hostname",
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const { phase, progress, error, upload: runUpload } = useArchiveUpload();
  const busy = phase === "uploading" || phase === "verifying";

  async function handleFile(file: File | undefined) {
    if (!file || busy) return;
    const result = await runUpload(file);
    if (result) onUploaded(result);
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void handleFile(e.dataTransfer.files?.[0]);
      }}
      className={cn(
        "flex w-full flex-col items-center justify-center gap-3 rounded-md border-2 border-dashed px-6 py-12 text-center transition-colors disabled:cursor-progress",
        dragOver
          ? "border-primary/60 bg-primary/5"
          : "border-border hover:border-primary/40 hover:bg-accent",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".zip,.tar.gz,.tgz"
        hidden
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />
      <span
        className={cn(
          "flex h-10 w-10 items-center justify-center rounded-md border",
          dragOver || upload
            ? "border-primary/40 bg-primary/10 text-primary"
            : "border-border bg-secondary text-muted-foreground",
        )}
      >
        {busy ? (
          <Loader2 className="size-5 animate-spin" />
        ) : upload ? (
          <FileArchive className="size-5" />
        ) : (
          <FolderUp className="size-5" />
        )}
      </span>

      {busy ? (
        <div className="flex w-full max-w-xs flex-col gap-1.5">
          <span className="text-[13px] font-medium">
            {phase === "verifying" ? "Verifying..." : `Uploading ${progress}%`}
          </span>
          <div className="bg-border h-1 w-full overflow-hidden rounded-full">
            <div
              className="bg-primary h-full transition-all"
              style={{ width: `${phase === "verifying" ? 100 : progress}%` }}
            />
          </div>
        </div>
      ) : upload ? (
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[12.5px] font-medium">
            {upload.fileName}
          </span>
          <span className="text-muted-foreground text-[11.5px]">
            {formatBytes(upload.sizeBytes)} - click or drop another to replace
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="text-[13px] font-medium">Drop a zip or tarball</span>
          <span className="text-muted-foreground text-[11.5px]">
            Or <span className="underline">browse files</span> - {hint}
          </span>
        </div>
      )}

      {error ? (
        <span className="text-destructive text-[11.5px]">{error}</span>
      ) : null}
    </button>
  );
}
