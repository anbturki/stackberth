"use client";

import {
  ADDON_INSTALL_STAGES,
  ADDON_UNINSTALL_STAGES,
  type AddonInstallStage,
  type AddonUninstallStage,
} from "@aliturki/stackberth-common/schemas";
import { useAdminHostClusterAddonEvents } from "../hooks/use-admin-host-cluster-addon-events";

type EventRow = {
  id: string;
  stage: string;
  status: string;
  message: string | null;
  durationMs: number | null;
  occurredAt: string;
};

type StageStatus = "pending" | "running" | "done" | "error";

type StageRow = {
  stage: string;
  label: string;
  status: StageStatus;
  durationMs: number | null;
  message: string | null;
};

const INSTALL_LABELS: Record<AddonInstallStage, string> = {
  "repo-add": "Add Helm repo",
  "repo-update": "Update Helm repo",
  "render-apply": "Render + apply chart",
  "wait-extras": "Wait for prerequisites",
  "apply-extras": "Apply extra manifests",
};

const UNINSTALL_LABELS: Record<AddonUninstallStage, string> = {
  "delete-namespaced": "Delete namespaced resources",
  "delete-cluster-scoped": "Delete cluster-scoped resources",
  "delete-crds": "Delete CRDs",
  "delete-namespace": "Delete namespace",
};

const STAGE_COLOR: Record<StageStatus, string> = {
  pending: "text-muted-foreground",
  running: "text-blue-600 dark:text-blue-400",
  done: "text-emerald-700 dark:text-emerald-400",
  error: "text-destructive",
};

const STAGE_GLYPH: Record<StageStatus, string> = {
  pending: "○",
  running: "●",
  done: "✓",
  error: "✗",
};

export function AddonProgress({
  hostClusterId,
  addonId,
  phase,
  active,
}: {
  hostClusterId: string;
  addonId: string;
  phase: "install" | "uninstall";
  active: boolean;
}) {
  const query = useAdminHostClusterAddonEvents(hostClusterId, addonId, active);
  const events = ((query.data ?? []) as EventRow[]) ?? [];
  const stages =
    phase === "install" ? ADDON_INSTALL_STAGES : ADDON_UNINSTALL_STAGES;
  const labels: Record<string, string> =
    phase === "install" ? INSTALL_LABELS : UNINSTALL_LABELS;
  const rows = collapseStages(events, [...stages], labels);

  if (query.isLoading && events.length === 0) {
    return (
      <div className="text-muted-foreground text-[11.5px]">
        Loading progress...
      </div>
    );
  }
  if (query.error) {
    return (
      <div className="text-destructive text-[11.5px]">
        Failed to load progress
      </div>
    );
  }
  if (events.length === 0) {
    return (
      <div className="text-muted-foreground text-[11.5px]">
        Waiting for the Job pod to schedule. Progress events arrive within a few
        seconds.
      </div>
    );
  }
  return (
    <ol className="space-y-1">
      {rows.map((r) => (
        <StageItem key={r.stage} row={r} />
      ))}
    </ol>
  );
}

function StageItem({ row }: { row: StageRow }) {
  return (
    <li className="flex items-center gap-3 text-[12px]">
      <span className={`w-4 text-center font-mono ${STAGE_COLOR[row.status]}`}>
        {STAGE_GLYPH[row.status]}
      </span>
      <span className="flex-1 truncate">{row.label}</span>
      {row.durationMs !== null && row.status !== "pending" && (
        <span className="text-muted-foreground tabular-nums text-[11px]">
          {formatDuration(row.durationMs)}
        </span>
      )}
      {row.status === "error" && row.message && (
        <span className="text-destructive max-w-[40%] truncate font-mono text-[10.5px]">
          {row.message}
        </span>
      )}
    </li>
  );
}

function collapseStages(
  events: EventRow[],
  stages: string[],
  labels: Record<string, string>,
): StageRow[] {
  const byStage = new Map<string, StageRow>();
  for (const s of stages) {
    byStage.set(s, {
      stage: s,
      label: labels[s] ?? s,
      status: "pending",
      durationMs: null,
      message: null,
    });
  }
  for (const e of events) {
    const row = byStage.get(e.stage);
    if (!row) continue;
    if (e.status === "start" && row.status === "pending") {
      row.status = "running";
    } else if (e.status === "end") {
      row.status = "done";
      row.durationMs = e.durationMs;
    } else if (e.status === "error") {
      row.status = "error";
      row.durationMs = e.durationMs;
      row.message = e.message;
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
