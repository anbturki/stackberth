import {
  type BuildStep,
  buildStepDisplayName,
  type SourceKind,
} from "@aliturki/stackberth-common/schemas";
import { cn } from "@/lib/utils";
import { stepDescription, stepMeta } from "./deploy-copy";
import { StatusIcon } from "./status-icon";

export function DeployStepRow({
  step,
  sourceKind,
  current,
  last,
}: {
  step: BuildStep;
  sourceKind: SourceKind;
  current: boolean;
  last: boolean;
}) {
  return (
    <div className="flex gap-3">
      <div className="flex flex-col items-center">
        <span className="bg-background flex size-7 shrink-0 items-center justify-center rounded-full border">
          <StatusIcon status={step.status} />
        </span>
        {last ? null : <span className="bg-border my-0.5 w-px flex-1" />}
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 pb-3",
          current && "bg-accent/40",
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium">
            {buildStepDisplayName(step, sourceKind)}
          </div>
          <div className="text-muted-foreground text-[11.5px]">
            {stepDescription(step.ordinal)}
          </div>
          {step.statusMessage ? (
            <div className="text-destructive mt-0.5 truncate text-[11px]">
              {step.statusMessage}
            </div>
          ) : null}
        </div>
        <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">
          {stepMeta(step)}
        </span>
      </div>
    </div>
  );
}
