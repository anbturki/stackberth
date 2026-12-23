import type { PipelineStatus } from "@aliturki/stackberth-common/schemas";
import { STATUS_TONE_DOT } from "@/components/common/status-tone";
import { cn } from "@/lib/utils";
import { isFailed, isSucceeded } from "./deploy-copy";

export function DeployProgressBar({
  pct,
  pipeline,
}: {
  pct: number;
  pipeline: PipelineStatus;
}) {
  return (
    <div className="bg-secondary h-1.5 w-full overflow-hidden rounded-full">
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-500",
          isFailed(pipeline)
            ? "bg-destructive"
            : isSucceeded(pipeline)
              ? STATUS_TONE_DOT.ok
              : "bg-primary",
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
