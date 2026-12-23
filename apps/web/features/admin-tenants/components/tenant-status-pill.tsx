"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { probeAdminTenant } from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";
import { tenantsKeys } from "../api";

type Kind = "subdomain" | "customDomain";

type Probe = {
  kind: Kind;
  url: string;
  status: "reachable" | "unreachable";
  httpCode: number | null;
  latencyMs: number;
  error: string | null;
};

const PILL_TONE = {
  pending: {
    text: "text-muted-foreground",
    dot: "bg-muted-foreground/30 animate-pulse",
  },
  unknown: {
    text: "text-amber-600 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  missing: {
    text: "text-muted-foreground italic",
    dot: null,
  },
  reachable: {
    text: "text-emerald-600 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  unreachable: {
    text: "text-destructive",
    dot: "bg-destructive",
  },
} as const;

type Tone = keyof typeof PILL_TONE;

export function TenantStatusPill({
  tenantId,
  kind,
  compact = false,
}: {
  tenantId: string;
  kind?: Kind;
  compact?: boolean;
}) {
  const q = useQuery({
    queryKey: [...tenantsKeys.byId(tenantId), "probe"],
    queryFn: () => unwrapApi(probeAdminTenant(tenantId)),
    refetchInterval: 30_000,
    staleTime: 25_000,
  });

  if (q.isPending) {
    return <Pill tone="pending" label={compact ? "..." : "checking"} />;
  }
  if (q.error || !q.data) {
    return <Pill tone="unknown" label="unknown" />;
  }
  const probe = pickProbe(q.data.probes, kind);
  if (!probe) {
    return <Pill tone="missing" label="not configured" />;
  }
  if (probe.status === "reachable") {
    return (
      <Pill
        tone="reachable"
        label="reachable"
        title={`${probe.url} - HTTP ${probe.httpCode} in ${probe.latencyMs}ms`}
        extra={
          !compact && probe.httpCode != null ? (
            <span className="text-muted-foreground ml-1">
              {probe.httpCode} - {probe.latencyMs}ms
            </span>
          ) : null
        }
      />
    );
  }
  return (
    <Pill
      tone="unreachable"
      label="unreachable"
      title={`${probe.url} - ${probe.error ?? "no response"}`}
      extra={
        !compact && probe.error ? (
          <span className="text-muted-foreground ml-1 max-w-[180px] truncate">
            {probe.error}
          </span>
        ) : null
      }
    />
  );
}

function pickProbe(probes: Probe[], kind: Kind | undefined): Probe | undefined {
  if (kind) return probes.find((p) => p.kind === kind);
  return probes.find((p) => p.kind === "customDomain") ?? probes[0];
}

function Pill({
  tone,
  label,
  title,
  extra,
}: {
  tone: Tone;
  label: string;
  title?: string;
  extra?: ReactNode;
}) {
  const t = PILL_TONE[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] ${t.text}`}
      title={title}
    >
      {t.dot && (
        <span className={`inline-block h-1.5 w-1.5 rounded-full ${t.dot}`} />
      )}
      {label}
      {extra}
    </span>
  );
}
