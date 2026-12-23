import type { BuildStep } from "@aliturki/stackberth-common/schemas";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  MinusCircle,
} from "lucide-react";

export function StatusIcon({ status }: { status: BuildStep["status"] }) {
  if (status === "succeeded")
    return <CheckCircle2 className="size-4 text-ok" />;
  if (status === "failed")
    return <AlertCircle className="text-destructive size-4" />;
  if (status === "running")
    return <Loader2 className="size-4 animate-spin text-info" />;
  if (status === "skipped")
    return <MinusCircle className="text-muted-foreground size-4" />;
  return <Clock className="text-muted-foreground size-4" />;
}
