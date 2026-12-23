import {
  STATUS_TONE_BADGE,
  type StatusTone,
} from "@/components/common/status-tone";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Rolled-up runtime state from GET /api/services/:id. Single pill that
// covers the whole pipeline: build -> deploy -> live instance.
const RUNTIME_TONE: Record<string, StatusTone> = {
  running: "ok",
  starting: "warn",
  idle: "idle",
  deploying: "warn",
  building: "warn",
  crashed: "err",
  "deploy-failed": "err",
  "build-failed": "err",
  "build-blocked": "err",
  "not-deployed": "idle",
};

const RUNTIME_LABEL: Record<string, string> = {
  running: "Running",
  starting: "Starting",
  idle: "Idle",
  deploying: "Deploying",
  building: "Building",
  crashed: "Crashed",
  "deploy-failed": "Deploy failed",
  "build-failed": "Build failed",
  "build-blocked": "Deploy blocked",
  "not-deployed": "Not deployed",
};

export function RuntimePill({
  runtime,
}: {
  runtime: { state: string; message: string | null };
}) {
  const tone = RUNTIME_TONE[runtime.state] ?? "idle";
  const label = RUNTIME_LABEL[runtime.state] ?? runtime.state;
  return (
    <Badge
      variant="outline"
      className={cn("font-medium", STATUS_TONE_BADGE[tone])}
    >
      {label}
    </Badge>
  );
}
