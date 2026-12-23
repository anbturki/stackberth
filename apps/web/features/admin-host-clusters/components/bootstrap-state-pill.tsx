"use client";

import type { HostClusterBootstrapState } from "@aliturki/stackberth-common/constants";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { hostClustersApi, hostClustersKeys } from "../api";

const POLL_MS = 5000;

const TERMINAL_STATES: ReadonlySet<HostClusterBootstrapState> = new Set([
  "active",
  "failed",
]);

const EMERALD_PILL =
  "bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300";

const STATE_STYLES: Record<HostClusterBootstrapState, string> = {
  pending:
    "bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300",
  ready: "bg-sky-500/15 border-sky-500/30 text-sky-700 dark:text-sky-300",
  active: EMERALD_PILL,
  failed: "bg-red-500/15 border-red-500/30 text-red-700 dark:text-red-300",
};

const UNKNOWN_PILL =
  "bg-secondary border-border text-muted-foreground inline-flex h-[18px] items-center rounded-full border px-1.5 text-[10px]";

const STATE_LABELS: Record<HostClusterBootstrapState, string> = {
  pending: "no nodes yet - click Connect to issue bootstrap credentials",
  ready: "credentials issued - waiting for install.sh to run on a node",
  active: "connected",
  failed: "bootstrap failed",
};

function isKnownState(s: string): s is HostClusterBootstrapState {
  return s in STATE_STYLES;
}

export function BootstrapStatePill({
  id,
  initialState,
  initialKubeconfigAttachedAt,
}: {
  id: string;
  initialState: HostClusterBootstrapState;
  initialKubeconfigAttachedAt: string | null;
}) {
  // Terminal rows pay zero network: the row is already done; nothing on the
  // server will change its state. The list reload on next navigation picks
  // up any out-of-band updates.
  const enabled = !TERMINAL_STATES.has(initialState);

  const query = useQuery({
    queryKey: hostClustersKeys.byId(id),
    queryFn: () => hostClustersApi.byId(id),
    enabled,
    refetchInterval: (q) => {
      const raw = q.state.data?.bootstrapState ?? initialState;
      return isKnownState(raw) && TERMINAL_STATES.has(raw) ? false : POLL_MS;
    },
    staleTime: POLL_MS,
  });

  const rawState = query.data?.bootstrapState ?? initialState;
  const state: HostClusterBootstrapState | null = isKnownState(rawState)
    ? rawState
    : null;
  const kubeconfigAttachedAt =
    query.data?.kubeconfigAttachedAt ?? initialKubeconfigAttachedAt;
  // Spinner = server-side work in flight. `pending` waits on a user action
  // (clicking Connect); showing a spinner there reads as progress that isn't
  // happening. Only animate when the next move is the api's, not the operator's.
  const isPolling = state === "ready";

  return (
    <span className="inline-flex items-center gap-2">
      {state ? (
        <span
          className={`inline-flex h-[18px] items-center gap-1 rounded-full border px-1.5 text-[10px] ${STATE_STYLES[state]}`}
          title={STATE_LABELS[state]}
        >
          {isPolling && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
          {state}
        </span>
      ) : (
        <span className={UNKNOWN_PILL} title={`unknown state: ${rawState}`}>
          {rawState}
        </span>
      )}
      {kubeconfigAttachedAt && (
        <span
          className={`inline-flex h-[18px] items-center rounded-full border px-1.5 text-[10px] ${EMERALD_PILL}`}
        >
          kubeconfig
        </span>
      )}
    </span>
  );
}
