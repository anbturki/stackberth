import type {
  BuildJob,
  PipelineStatus,
} from "@aliturki/stackberth-common/schemas";
import { GitBranch, X } from "lucide-react";
import {
  STATUS_TONE_DOT,
  STATUS_TONE_PANEL,
} from "@/components/common/status-tone";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isFailed, isFinished } from "./deploy-copy";

function StatusBadge({ pipeline }: { pipeline: PipelineStatus }) {
  const finished = isFinished(pipeline);
  const failed = isFailed(pipeline);
  const label = failed ? "failed" : finished ? "live" : "building";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
        failed
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : finished
            ? STATUS_TONE_PANEL.ok
            : STATUS_TONE_PANEL.warn,
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          failed
            ? "bg-destructive"
            : finished
              ? STATUS_TONE_DOT.ok
              : cn(STATUS_TONE_DOT.warn, "motion-safe:animate-pulse"),
        )}
      />
      {label}
    </span>
  );
}

export function DeployHeader({
  serviceSlug,
  build,
  pipeline,
  onClose,
}: {
  serviceSlug: string;
  build: BuildJob;
  pipeline: PipelineStatus;
  onClose: () => void;
}) {
  const title = isFinished(pipeline)
    ? isFailed(pipeline)
      ? "Deploy failed"
      : "Deployed"
    : "Deploying";
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
          {title}
          <span className="font-mono text-[13px]">{serviceSlug}</span>
          <StatusBadge pipeline={pipeline} />
        </div>
        <div className="text-muted-foreground mt-1 flex items-center gap-1.5 text-[11.5px]">
          {build.branch ? (
            <>
              <GitBranch className="size-3" />
              <span className="font-mono">{build.branch}</span>
              {build.commitSha ? (
                <>
                  <span className="bg-muted-foreground/40 size-1 rounded-full" />
                  <span className="font-mono">
                    {build.commitSha.slice(0, 8)}
                  </span>
                </>
              ) : null}
            </>
          ) : (
            <span className="font-mono">Uploaded source</span>
          )}
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-muted-foreground size-8 shrink-0"
        onClick={onClose}
        aria-label="Close"
      >
        <X className="size-4" />
      </Button>
    </div>
  );
}
