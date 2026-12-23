import {
  ENDPOINT_STEP_ORDINAL,
  type PipelineStatus,
} from "@aliturki/stackberth-common/schemas";
import { AlertCircle, Check, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isFailed, isRunning, isSucceeded } from "./deploy-copy";

interface Props {
  pipeline: PipelineStatus;
  hostname: string | null;
  isPublic: boolean;
  activeOrdinal: number | null;
  statusMessage: string | null;
  onDone: () => void;
  onCancel: () => void;
}

export function DeployOutcome({
  pipeline,
  hostname,
  isPublic,
  activeOrdinal,
  statusMessage,
  onDone,
  onCancel,
}: Props) {
  if (isSucceeded(pipeline)) {
    return (
      <div className="border-ok/30 bg-ok-bg flex items-center gap-3 rounded-md border px-4 py-3">
        <span className="bg-ok/15 text-ok flex size-7 shrink-0 items-center justify-center rounded-full">
          <Check className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium">Deployment is live</div>
          <div className="text-muted-foreground truncate text-[11.5px]">
            {isPublic && hostname ? (
              <>
                Serving traffic at{" "}
                <a
                  href={`https://${hostname}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-foreground inline-flex items-center gap-1 font-mono hover:underline"
                >
                  {hostname}
                  <ExternalLink className="size-3" />
                </a>
              </>
            ) : (
              "Running internally - no public URL."
            )}
          </div>
        </div>
        <Button type="button" size="sm" onClick={onDone}>
          Done
        </Button>
      </div>
    );
  }

  if (isFailed(pipeline)) {
    return (
      <div className="flex items-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3">
        <span className="text-destructive flex size-7 shrink-0 items-center justify-center rounded-full bg-destructive/15">
          <AlertCircle className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium">Deployment failed</div>
          <div className="text-muted-foreground text-[11.5px]">
            {statusMessage ? (
              <span className="break-words">{statusMessage}</span>
            ) : null}
            <span className={statusMessage ? "block" : undefined}>
              See the build output below for the full error.
            </span>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Back
        </Button>
      </div>
    );
  }

  // Pod is Ready but the URL is not yet serving (DNS/TLS settling).
  if (isRunning(pipeline) && activeOrdinal === ENDPOINT_STEP_ORDINAL) {
    return (
      <div className="flex items-center gap-3 rounded-md border px-4 py-3">
        <Loader2 className="text-muted-foreground size-4 shrink-0 animate-spin" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium">
            App is live - finishing your URL
          </div>
          <div className="text-muted-foreground text-[11.5px]">
            {isPublic && hostname ? (
              <>
                Waiting for{" "}
                <span className="text-foreground font-mono">{hostname}</span> to
                come online (DNS + TLS certificate). This usually takes under a
                minute.
              </>
            ) : (
              "Finishing up..."
            )}
          </div>
        </div>
      </div>
    );
  }

  if (isRunning(pipeline)) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border px-4 py-2.5">
        <span className="text-muted-foreground inline-flex items-center gap-2 text-[12px]">
          <Loader2 className="size-3.5 animate-spin" />
          Streaming build output...
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    );
  }

  return null;
}
