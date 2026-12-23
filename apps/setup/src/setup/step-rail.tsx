import { CheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { STEP_TITLE, type Step } from "./steps";

type StepRailProps = {
  steps: readonly Step[];
  current: Step;
  isLocked: boolean;
  onSelect: (step: Step) => void;
};

export function StepRail({
  steps,
  current,
  isLocked,
  onSelect,
}: StepRailProps) {
  const currentIndex = steps.indexOf(current);
  return (
    <ol className="flex gap-1 overflow-x-auto md:flex-col">
      {steps.map((step, index) => {
        const isCurrent = step === current;
        const isDone = index < currentIndex;
        return (
          <li key={step}>
            <button
              type="button"
              disabled={isLocked || index >= currentIndex}
              aria-current={isCurrent ? "step" : undefined}
              onClick={() => onSelect(step)}
              className={cn(
                "flex w-full items-center gap-3 px-3 py-2 text-left text-sm whitespace-nowrap text-muted-foreground outline-none enabled:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                isCurrent && "bg-primary/10 text-foreground",
              )}
            >
              <span className="flex size-5 items-center justify-center font-mono text-xs">
                {isDone ? <CheckIcon className="size-4 text-ok" /> : index + 1}
              </span>
              {STEP_TITLE[step]}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
