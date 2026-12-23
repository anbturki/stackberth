"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { type LogRow, LogTerminal } from "@/components/log-terminal";
import { STREAM_STATUS, type StreamStatus } from "@/hooks/stream-status";
import { useBuildLogs } from "@/hooks/use-build-logs";

export function DeployLog({
  buildId,
  streaming,
}: {
  buildId: string;
  streaming: boolean;
}) {
  const { lines, status, retry } = useBuildLogs(buildId);
  const rows: LogRow[] = lines.map((l, i) => ({ n: i + 1, text: l.line }));
  const errored = status === STREAM_STATUS.ERROR;

  return (
    <LogTerminal
      title="Deploy output"
      rows={rows}
      heightClassName="h-[320px]"
      onRetry={errored ? retry : undefined}
      status={<LogStatus status={status} streaming={streaming} />}
      empty={emptyMessage(status)}
    />
  );
}

function LogStatus({
  status,
  streaming,
}: {
  status: StreamStatus;
  streaming: boolean;
}) {
  if (status === STREAM_STATUS.ERROR) {
    return (
      <span className="text-err inline-flex items-center gap-1.5">
        <AlertCircle className="size-3" />
        connection lost
      </span>
    );
  }
  if (streaming && status !== STREAM_STATUS.CLOSED) {
    return (
      <>
        <Loader2 className="size-3 animate-spin" />
        live
      </>
    );
  }
  return <>ended</>;
}

function emptyMessage(status: StreamStatus): string {
  if (status === STREAM_STATUS.ERROR) {
    return "We lost the connection to the live output. Retry to resume.";
  }
  if (status === STREAM_STATUS.CLOSED) {
    return "no log output captured";
  }
  return "waiting for output...";
}
