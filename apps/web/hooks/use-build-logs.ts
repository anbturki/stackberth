"use client";

import { useCallback, useEffect, useState } from "react";
import { STREAM_STATUS, type StreamStatus } from "./stream-status";

// Kept for the runtime live-log tab (features/services/live-log.tsx), which
// runs its own EventSource and only reuses this label union.
export type LogStreamState = "connecting" | "open" | "closed";

export interface BuildLogLine {
  ts: number;
  line: string;
}

export interface UseBuildLogsResult {
  lines: BuildLogLine[];
  status: StreamStatus;
  retry: () => void;
}

// Subscribes to /api/builds/:id/logs. Each "log" event delivers one
// line; lines accumulate locally. The cap prevents a runaway log from
// pinning the browser tab.
const MAX_LINES = 5_000;

export function useBuildLogs(buildId: string | null): UseBuildLogsResult {
  const [lines, setLines] = useState<BuildLogLine[]>([]);
  const [status, setStatus] = useState<StreamStatus>(STREAM_STATUS.CONNECTING);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setLines([]);
    setAttempt((n) => n + 1);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt is a re-subscribe key that re-runs the effect to rebuild the stream on retry.
  useEffect(() => {
    if (!buildId) {
      setLines([]);
      setStatus(STREAM_STATUS.CLOSED);
      return;
    }
    setStatus(STREAM_STATUS.CONNECTING);
    const url = `/api/builds/${buildId}/logs`;
    const es = new EventSource(url, { withCredentials: true });
    let endedCleanly = false;

    const onLog = (e: MessageEvent) => {
      try {
        const { line } = JSON.parse(e.data) as { line: string };
        setLines((prev) => {
          const next = [...prev, { ts: Date.now(), line }];
          if (next.length > MAX_LINES) next.splice(0, next.length - MAX_LINES);
          return next;
        });
      } catch {
        /* malformed; ignore */
      }
    };
    const onStatus = () => {
      // Build hit terminal status; the server ends the stream. Close
      // locally so the follow-up error event isn't read as a failure.
      endedCleanly = true;
      setStatus(STREAM_STATUS.CLOSED);
      es.close();
    };
    const onOpen = () => setStatus(STREAM_STATUS.OPEN);
    // EventSource retries transient drops on its own (readyState stays
    // CONNECTING); only surface an error once it has given up (CLOSED).
    const onError = () => {
      if (endedCleanly) return;
      setStatus(
        es.readyState === EventSource.CLOSED
          ? STREAM_STATUS.ERROR
          : STREAM_STATUS.CONNECTING,
      );
    };

    es.addEventListener("log", onLog);
    es.addEventListener("status", onStatus);
    es.addEventListener("open", onOpen);
    es.addEventListener("error", onError);

    return () => {
      es.removeEventListener("log", onLog);
      es.removeEventListener("status", onStatus);
      es.removeEventListener("open", onOpen);
      es.removeEventListener("error", onError);
      es.close();
    };
  }, [buildId, attempt]);

  return { lines, status, retry };
}
