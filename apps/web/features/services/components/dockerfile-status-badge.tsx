"use client";

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export type DockerfileStatus = "unknown" | "checking" | "found" | "missing";

export function DockerfileStatusBadge({
  status,
  path,
}: {
  status: DockerfileStatus;
  path: string;
}) {
  if (status === "checking") {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Checking for Dockerfile at <code>{path}</code>...
      </div>
    );
  }
  if (status === "found") {
    return (
      <div className="flex items-center gap-2 text-sm text-emerald-600">
        <CheckCircle2 className="h-4 w-4" />
        Dockerfile detected at <code>{path}</code>
      </div>
    );
  }
  if (status === "missing") {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>No Dockerfile at {path}</AlertTitle>
        <AlertDescription>
          You can still create the service; it won't deploy until a Dockerfile
          is added to the repo (or you change the path below).
        </AlertDescription>
      </Alert>
    );
  }
  return null;
}
