import { AlertTriangle, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Detection, DetectStatus } from "../types";

interface Props {
  fileName: string;
  detection: Detection;
  status: DetectStatus;
  onRedetect: () => void;
}

// Result of the source inspection. Three states: inspecting,
// Dockerfile found (path + port), and no Dockerfile (a warning - a
// Dockerfile is required to build, but the path is still editable below).
// The Re-detect button re-runs the inspector against the same upload.
export function DetectCard({ fileName, detection, status, onRedetect }: Props) {
  const loading = status === "loading";
  const noDockerfile = !loading && !detection?.hasDockerfile;

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-md border p-3.5",
        noDockerfile
          ? "border-[var(--warn)]/35 bg-[var(--warn-bg)]"
          : "bg-secondary/50",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
          noDockerfile
            ? "border-[var(--warn)]/30 bg-[var(--warn)]/10 text-[var(--warn)]"
            : "border-primary/20 bg-primary/10 text-primary",
        )}
      >
        {loading ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : noDockerfile ? (
          <AlertTriangle className="size-3.5" />
        ) : (
          <Sparkles className="size-3.5" />
        )}
      </span>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {loading ? (
          <p className="text-[12px] font-semibold">Inspecting your source...</p>
        ) : noDockerfile ? (
          <>
            <p className="text-[12px] font-semibold text-[var(--warn)]">
              No Dockerfile detected
            </p>
            <p className="text-muted-foreground text-[11.5px] leading-snug">
              Add a <span className="font-mono">Dockerfile</span> to{" "}
              <span className="font-mono">{fileName}</span>, or set its path
              below if it lives in a subdirectory.
            </p>
          </>
        ) : (
          <>
            <p className="text-[12px] font-semibold">
              Dockerfile detected in{" "}
              <span className="font-mono">{fileName}</span>
            </p>
            <p className="text-muted-foreground text-[11.5px] leading-snug">
              Building{" "}
              <span className="font-mono">{detection?.dockerfilePath}</span>,
              listening on port{" "}
              <span className="font-mono">{detection?.port}</span>.
            </p>
          </>
        )}
      </div>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-mr-1 -mt-1 shrink-0"
        onClick={onRedetect}
        disabled={loading}
      >
        <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
        Re-detect
      </Button>
    </div>
  );
}
