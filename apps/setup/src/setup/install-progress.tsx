import { CheckIcon, CircleIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import { INSTALL_STEPS, type InstallStep } from "stackberth/settings";
import type { InstallProgress } from "./use-install-progress";

const STEP_LABEL: Record<InstallStep, string> = {
  configure: "Write the settings",
  download: "Download Stackberth",
  start: "Start it",
  admin: "Create your account",
};

const STATUSES = ["waiting", "running", "failed", "done"] as const;
type Status = (typeof STATUSES)[number];

const STATUS_ICON: Record<Status, React.ReactNode> = {
  waiting: <CircleIcon className="size-4 text-muted-foreground" />,
  running: (
    <LoaderCircleIcon className="size-4 animate-spin text-primary motion-reduce:animate-none" />
  ),
  failed: <XIcon className="size-4 text-err" />,
  done: <CheckIcon className="size-4 text-ok" />,
};

const STATUS_TEXT: Record<Status, string> = {
  waiting: "Waiting",
  running: "In progress",
  failed: "Failed",
  done: "Done",
};

function statusOf(step: InstallStep, progress: InstallProgress): Status {
  if (progress.url) return "done";
  const current = progress.step ? INSTALL_STEPS.indexOf(progress.step) : 0;
  const index = INSTALL_STEPS.indexOf(step);
  if (index < current) return "done";
  if (index > current) return "waiting";
  return progress.failure ? "failed" : "running";
}

export function InstallProgressList({
  progress,
}: {
  progress: InstallProgress;
}) {
  return (
    <ol className="flex flex-col gap-3" aria-live="polite">
      {INSTALL_STEPS.map((step) => {
        const status = statusOf(step, progress);
        return (
          <li key={step} className="flex items-center gap-3 text-sm">
            {STATUS_ICON[status]}
            <span>{STEP_LABEL[step]}</span>
            <span className="sr-only">{STATUS_TEXT[status]}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function InstallOutput({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer text-sm text-muted-foreground">
        Show details
      </summary>
      <pre className="mt-3 max-h-64 overflow-auto bg-muted p-4 font-mono text-xs">
        {lines.join("\n")}
      </pre>
    </details>
  );
}
