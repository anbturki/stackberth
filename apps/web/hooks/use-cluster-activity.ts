"use client";

import type {
  ClusterActivityEntry,
  PodLogScope,
} from "@aliturki/stackberth-common/schemas";
import { useEffect, useState } from "react";

export type ActivityStreamState = "connecting" | "open" | "closed";

export interface UseClusterActivityResult {
  entries: ClusterActivityEntry[];
  state: ActivityStreamState;
}

export function useClusterActivity(
  id: string,
  logScope: PodLogScope,
): UseClusterActivityResult {
  const [entries, setEntries] = useState<ClusterActivityEntry[]>([]);
  const [state, setState] = useState<ActivityStreamState>("connecting");

  useEffect(() => {
    const url = `/api/clusters/${id}/activity/stream?logs=${logScope}`;
    const es = new EventSource(url, { withCredentials: true });

    const onActivity = (e: MessageEvent) => {
      try {
        const feed = JSON.parse(e.data) as { entries: ClusterActivityEntry[] };
        setEntries(feed.entries);
      } catch {
        // Ignore malformed payloads; next emit will overwrite.
      }
    };
    const onOpen = () => setState("open");
    const onError = () => setState("connecting");

    es.addEventListener("activity", onActivity);
    es.addEventListener("open", onOpen);
    es.addEventListener("error", onError);

    return () => {
      es.removeEventListener("activity", onActivity);
      es.removeEventListener("open", onOpen);
      es.removeEventListener("error", onError);
      es.close();
      setState("closed");
    };
  }, [id, logScope]);

  return { entries, state };
}
