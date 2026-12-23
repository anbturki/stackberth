"use client";

import { useEffect, useState } from "react";
import type { GetCluster } from "@/lib/api-client";

export type ClusterStreamState = "connecting" | "open" | "closed";

export interface UseClusterStreamResult {
  cluster: GetCluster;
  state: ClusterStreamState;
}

// Subscribes to /api/clusters/:id/stream and keeps `cluster` in sync.
// EventSource auto-reconnects on transport errors with backoff baked into
// the browser, so we don't need our own retry loop.
export function useClusterStream(
  id: string,
  initial: GetCluster,
): UseClusterStreamResult {
  const [cluster, setCluster] = useState<GetCluster>(initial);
  const [state, setState] = useState<ClusterStreamState>("connecting");

  useEffect(() => {
    const url = `/api/clusters/${id}/stream`;
    const es = new EventSource(url, { withCredentials: true });

    const onCluster = (e: MessageEvent) => {
      try {
        setCluster(JSON.parse(e.data) as GetCluster);
      } catch {
        // Ignore malformed payloads; next emit will overwrite.
      }
    };
    const onOpen = () => setState("open");
    const onError = () => setState("connecting");

    es.addEventListener("cluster", onCluster);
    es.addEventListener("open", onOpen);
    es.addEventListener("error", onError);

    return () => {
      es.removeEventListener("cluster", onCluster);
      es.removeEventListener("open", onOpen);
      es.removeEventListener("error", onError);
      es.close();
      setState("closed");
    };
  }, [id]);

  return { cluster, state };
}
