"use client";

import {
  AGENT_BOOTSTRAP_STAGES,
  APISERVER_REACH_BOOTSTRAP_STAGES,
  BOOTSTRAP_STAGES,
  type BootstrapStage,
} from "@aliturki/stackberth-common/schemas";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { listAdminHostClusterEvents } from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";
import { formatRelativeTime } from "@/lib/format";

type EventRow = {
  id: string;
  deviceCode: string | null;
  requestedRole: string | null;
  stage: string;
  status: string;
  message: string | null;
  durationMs: number | null;
  occurredAt: string;
};

const STAGE_STATUSES = ["pending", "running", "done", "error"] as const;
type StageStatus = (typeof STAGE_STATUSES)[number];

type StageRow = {
  stage: BootstrapStage;
  status: StageStatus;
  durationMs: number | null;
  message: string | null;
  occurredAt: string | null;
};

const ATTEMPT_ROLES = ["server", "agent"] as const;
type AttemptRole = (typeof ATTEMPT_ROLES)[number];

const ATTEMPT_STATES = [
  "live",
  "done",
  "error",
  "abandoned",
  "superseded",
] as const;
type AttemptState = (typeof ATTEMPT_STATES)[number];

type Attempt = {
  deviceCode: string;
  role: AttemptRole;
  startedAt: string;
  lastEventAt: string;
  state: AttemptState;
  rows: StageRow[];
};

// An attempt with no events in this window is treated as abandoned (operator
// Ctrl-C'd the script, lost network, etc). Stage events from a healthy run
// land every few seconds; 5 min covers slow CNI installs while still flagging
// truly-stuck cards quickly.
const STALE_THRESHOLD_MS = 5 * 60 * 1000;

const STAGE_LABELS: Record<BootstrapStage, string> = {
  preflight: "Preflight",
  device_auth: "Device authorization",
  fetch_credentials: "Fetch credentials",
  tailscale_up: "Tailscale up",
  k3s_install: "K3s install",
  cilium_install: "Cilium install",
  traefik_install: "Traefik install",
  cloudflared_install: "Tunnel connector install",
  tailscale_operator: "Tailscale operator",
  node_ip_selfheal: "Node IP self-heal",
  handback: "Handback",
  done: "Done",
};

const REACH_STAGES = new Set<BootstrapStage>(APISERVER_REACH_BOOTSTRAP_STAGES);

// A server bootstrap runs one reach stage and skips the other, so the skipped
// one would sit pending forever between two completed rows. Drop whichever has
// not reported: a live run grows the row as soon as the real stage starts.
function serverStages(events: EventRow[]): BootstrapStage[] {
  const reported = new Set(events.map((e) => e.stage));
  return BOOTSTRAP_STAGES.filter(
    (s) => !REACH_STAGES.has(s) || reported.has(s),
  );
}

export function BootstrapProgress({
  hostClusterId,
}: {
  hostClusterId: string;
}) {
  // Default off: a fresh page load no longer pings the API every 2s. Operator
  // explicitly opts in via the Watch toggle after they paste the command on
  // the box. Refresh button covers the "I just want to check" case.
  const [watching, setWatching] = useState(false);

  const query = useQuery({
    queryKey: ["host-cluster-events", hostClusterId],
    queryFn: () =>
      unwrapApi(listAdminHostClusterEvents(hostClusterId)) as Promise<
        EventRow[]
      >,
    refetchInterval: (q) => {
      if (!watching) return false;
      const data = q.state.data as EventRow[] | undefined;
      if (!data) return 2000;
      const attempts = groupAttempts(data, Date.now());
      const anyLive = attempts.some((a) => a.state === "live");
      return anyLive ? 2000 : false;
    },
  });

  const events = query.data ?? [];
  const attempts = events.length > 0 ? groupAttempts(events, Date.now()) : [];
  const anyLive = attempts.some((a) => a.state === "live");

  return (
    <div className="space-y-3">
      <ActivityToolbar
        watching={watching}
        onToggleWatch={() => setWatching((v) => !v)}
        onRefresh={() => query.refetch()}
        refreshing={query.isFetching}
        anyLive={anyLive}
      />
      <ActivityBody
        loading={query.isLoading}
        error={query.error}
        events={events}
        attempts={attempts}
      />
    </div>
  );
}

function ActivityToolbar({
  watching,
  onToggleWatch,
  onRefresh,
  refreshing,
  anyLive,
}: {
  watching: boolean;
  onToggleWatch: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  anyLive: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-muted-foreground text-[11.5px]">
        Snapshot of the latest events. Click{" "}
        <span className="font-medium">Watch</span> to poll live while a script
        is running on the box.
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={refreshing}
          className="h-8 gap-1.5 text-xs"
        >
          <RefreshCw
            className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
        <Button
          type="button"
          variant={watching ? "default" : "outline"}
          size="sm"
          onClick={onToggleWatch}
          className="h-8 gap-1.5 text-xs"
        >
          {watching ? (
            <EyeOff className="size-3.5" />
          ) : (
            <Eye className="size-3.5" />
          )}
          {watching ? (anyLive ? "Watching..." : "Stop watching") : "Watch"}
        </Button>
      </div>
    </div>
  );
}

function ActivityBody({
  loading,
  error,
  events,
  attempts,
}: {
  loading: boolean;
  error: unknown;
  events: EventRow[];
  attempts: Attempt[];
}) {
  if (loading) {
    return <div className="text-muted-foreground text-[12px]">Loading...</div>;
  }
  if (error) {
    return (
      <div className="text-destructive text-[12px]">
        Failed to load events: {String(error)}
      </div>
    );
  }
  if (events.length === 0) {
    return (
      <div className="text-muted-foreground text-[12px]">
        No bootstrap or join activity yet. Reveal one of the action panels above
        and run the command on a fresh box to see progress here.
      </div>
    );
  }
  if (attempts.length === 0) {
    return (
      <div className="text-muted-foreground text-[12px]">
        Events present but unattributable (token rows missing).
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      {attempts.map((a) => (
        <AttemptCard key={a.deviceCode} attempt={a} />
      ))}
    </div>
  );
}

function AttemptCard({ attempt }: { attempt: Attempt }) {
  // Live attempts auto-open: the operator who just ran the script wants to
  // see progress without an extra click. Everything else (done, error,
  // abandoned, superseded) opens on click.
  const [open, setOpen] = useState(attempt.state === "live");
  const heading = attempt.role === "server" ? "Server bootstrap" : "Agent join";
  const dimmed =
    attempt.state === "abandoned" || attempt.state === "superseded";
  return (
    <div
      className={`border-border/60 rounded-md border ${dimmed ? "opacity-60" : ""}`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="hover:bg-secondary/40 flex w-full items-center gap-3 rounded-md px-3 py-2 text-left"
      >
        {open ? (
          <ChevronDown className="text-muted-foreground size-3.5 shrink-0" />
        ) : (
          <ChevronRight className="text-muted-foreground size-3.5 shrink-0" />
        )}
        <span className="text-[12.5px] font-medium">{heading}</span>
        <AttemptBadge state={attempt.state} />
        <span className="text-muted-foreground ml-auto text-[11px]">
          started {formatRelativeTime(attempt.startedAt)}
        </span>
      </button>
      {open && (
        <ol className="border-border/60 space-y-1.5 border-t px-3 py-2.5">
          {attempt.rows.map((r) => (
            <StageItem key={r.stage} row={r} />
          ))}
        </ol>
      )}
    </div>
  );
}

const BADGE_STYLE: Record<AttemptState, string> = {
  live: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  done: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  error: "bg-destructive/15 text-destructive",
  abandoned: "bg-muted text-muted-foreground border border-border/60",
  superseded: "bg-muted text-muted-foreground border border-border/60",
};

function AttemptBadge({ state }: { state: AttemptState }) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${BADGE_STYLE[state]}`}
    >
      {state}
    </span>
  );
}

function StageItem({ row }: { row: StageRow }) {
  const [open, setOpen] = useState(false);
  const hasMessage = Boolean(row.message);
  const colors: Record<StageStatus, string> = {
    pending: "text-muted-foreground",
    running: "text-blue-600 dark:text-blue-400",
    done: "text-emerald-700 dark:text-emerald-400",
    error: "text-destructive",
  };
  const glyph: Record<StageStatus, string> = {
    pending: "○",
    running: "●",
    done: "✓",
    error: "✗",
  };
  return (
    <li>
      <button
        type="button"
        onClick={() => hasMessage && setOpen((v) => !v)}
        className={`flex w-full items-center gap-3 text-left text-[12.5px] ${
          hasMessage ? "cursor-pointer" : "cursor-default"
        }`}
      >
        <span className={`w-4 text-center font-mono ${colors[row.status]}`}>
          {glyph[row.status]}
        </span>
        <span className="flex-1 truncate">{STAGE_LABELS[row.stage]}</span>
        {row.durationMs !== null && row.status !== "pending" && (
          <span className="text-muted-foreground tabular-nums text-[11px]">
            {formatDuration(row.durationMs)}
          </span>
        )}
        {hasMessage && (
          <span className="text-muted-foreground text-[10px]">
            {open ? "hide" : "log"}
          </span>
        )}
      </button>
      {open && row.message && (
        <pre className="bg-secondary text-foreground mt-1 ml-7 overflow-x-auto rounded px-2 py-1.5 font-mono text-[10.5px] whitespace-pre-wrap">
          {row.message}
        </pre>
      )}
    </li>
  );
}

function groupAttempts(events: EventRow[], nowMs: number): Attempt[] {
  const byCode = new Map<
    string,
    { role: AttemptRole; startedAt: string; events: EventRow[] }
  >();
  for (const e of events) {
    if (!e.deviceCode) continue;
    const role: AttemptRole = e.requestedRole === "agent" ? "agent" : "server";
    const group = byCode.get(e.deviceCode);
    if (group) {
      group.events.push(e);
    } else {
      byCode.set(e.deviceCode, {
        role,
        startedAt: e.occurredAt,
        events: [e],
      });
    }
  }
  const attempts: Attempt[] = [];
  for (const [deviceCode, g] of byCode) {
    const stages =
      g.role === "agent" ? AGENT_BOOTSTRAP_STAGES : serverStages(g.events);
    const rows = collapseStages(g.events, stages);
    const doneRow = rows.find((r) => r.stage === "done");
    const erroredRow = rows.find((r) => r.status === "error");
    const initialState: AttemptState = erroredRow
      ? "error"
      : doneRow?.status === "done"
        ? "done"
        : "live";
    const lastEventAt = g.events.reduce(
      (max, e) => (e.occurredAt > max ? e.occurredAt : max),
      g.startedAt,
    );
    attempts.push({
      deviceCode,
      role: g.role,
      startedAt: g.startedAt,
      lastEventAt,
      // Live attempts get a second-pass refinement (abandoned/superseded).
      state: initialState,
      rows,
    });
  }
  // Once an attempt of a given role reaches `done`, any earlier still-live
  // attempt of the same role is mooted: the newer run took over and the
  // older one will never complete. Mark superseded so the operator sees it
  // as gracefully-resolved rather than perpetually live.
  for (const a of attempts) {
    if (a.state !== "live") continue;
    const supersededByLater = attempts.some(
      (other) =>
        other !== a &&
        other.role === a.role &&
        other.state === "done" &&
        other.startedAt > a.startedAt,
    );
    if (supersededByLater) {
      a.state = "superseded";
      continue;
    }
    const ageMs = nowMs - new Date(a.lastEventAt).getTime();
    if (ageMs > STALE_THRESHOLD_MS) {
      a.state = "abandoned";
    }
  }
  // Newest attempt first so the live one (most likely what the operator just
  // kicked off) renders at the top.
  attempts.sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  return attempts;
}

function collapseStages(
  events: EventRow[],
  stages: readonly BootstrapStage[],
): StageRow[] {
  const byStage = new Map<BootstrapStage, StageRow>();
  for (const s of stages) {
    byStage.set(s, {
      stage: s,
      status: "pending",
      durationMs: null,
      message: null,
      occurredAt: null,
    });
  }
  for (const e of events) {
    const stage = e.stage as BootstrapStage;
    const row = byStage.get(stage);
    if (!row) continue;
    if (e.status === "start" && row.status === "pending") {
      row.status = "running";
      row.occurredAt = e.occurredAt;
    } else if (e.status === "end") {
      row.status = "done";
      row.durationMs = e.durationMs;
      row.message = e.message;
      row.occurredAt = e.occurredAt;
    } else if (e.status === "error") {
      row.status = "error";
      row.durationMs = e.durationMs;
      row.message = e.message;
      row.occurredAt = e.occurredAt;
    }
  }
  return stages.map((s) => {
    const row = byStage.get(s);
    if (!row) throw new Error("unreachable");
    return row;
  });
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s - m * 60);
  return `${m}m${rem}s`;
}
