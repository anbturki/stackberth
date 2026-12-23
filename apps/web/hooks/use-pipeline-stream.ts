"use client";

import type {
  BuildJob,
  ServiceDeploy,
} from "@aliturki/stackberth-common/schemas";
import { useCallback, useEffect, useState } from "react";
import { STREAM_STATUS, type StreamStatus } from "./stream-status";

type Snapshot = {
  builds: BuildJob[];
  deploys: ServiceDeploy[];
};

export interface UsePipelineStreamResult {
  builds: BuildJob[];
  deploys: ServiceDeploy[];
  status: StreamStatus;
  retry: () => void;
}

// Subscribes to /api/services/:id/pipeline-stream. Receives an initial
// snapshot, then merges incremental build_job-update / service_deploy-
// update events into local state. The browser auto-reconnects on transient
// disconnects; retry() force-rebuilds the stream after it has given up.
export function usePipelineStream(serviceId: string): UsePipelineStreamResult {
  const [builds, setBuilds] = useState<BuildJob[]>([]);
  const [deploys, setDeploys] = useState<ServiceDeploy[]>([]);
  const [status, setStatus] = useState<StreamStatus>(STREAM_STATUS.CONNECTING);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt is a re-subscribe key that re-runs the effect to rebuild the stream on retry.
  useEffect(() => {
    const url = `/api/services/${serviceId}/pipeline-stream`;
    const es = new EventSource(url, { withCredentials: true });
    setStatus(STREAM_STATUS.CONNECTING);

    const onSnapshot = (e: MessageEvent) => {
      try {
        const snap = JSON.parse(e.data) as Snapshot;
        setBuilds(snap.builds);
        setDeploys(snap.deploys);
      } catch {
        /* malformed; ignore */
      }
    };
    const onBuildUpdate = (e: MessageEvent) => {
      try {
        const row = JSON.parse(e.data) as BuildJob;
        setBuilds((prev) => upsertById(prev, row));
      } catch {
        /* malformed; ignore */
      }
    };
    const onDeployUpdate = (e: MessageEvent) => {
      try {
        const row = JSON.parse(e.data) as ServiceDeploy;
        setDeploys((prev) => upsertById(prev, row));
      } catch {
        /* malformed; ignore */
      }
    };
    const onOpen = () => setStatus(STREAM_STATUS.OPEN);
    // EventSource retries transient drops on its own (readyState stays
    // CONNECTING); only surface an error once it has given up (CLOSED).
    const onError = () =>
      setStatus(
        es.readyState === EventSource.CLOSED
          ? STREAM_STATUS.ERROR
          : STREAM_STATUS.CONNECTING,
      );

    es.addEventListener("snapshot", onSnapshot);
    es.addEventListener("build_job-update", onBuildUpdate);
    es.addEventListener("service_deploy-update", onDeployUpdate);
    es.addEventListener("open", onOpen);
    es.addEventListener("error", onError);

    return () => {
      es.removeEventListener("snapshot", onSnapshot);
      es.removeEventListener("build_job-update", onBuildUpdate);
      es.removeEventListener("service_deploy-update", onDeployUpdate);
      es.removeEventListener("open", onOpen);
      es.removeEventListener("error", onError);
      es.close();
    };
  }, [serviceId, attempt]);

  return { builds, deploys, status, retry };
}

function upsertById<T extends { id: string }>(rows: T[], row: T): T[] {
  const idx = rows.findIndex((r) => r.id === row.id);
  if (idx === -1) return [row, ...rows];
  const next = rows.slice();
  next[idx] = row;
  return next;
}
