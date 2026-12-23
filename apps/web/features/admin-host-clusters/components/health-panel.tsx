"use client";

import type { CheckStatus } from "@aliturki/stackberth-common/constants";
import { RefreshCw } from "lucide-react";
import { STATUS_TONE_DOT } from "@/components/common/status-tone";
import { Button } from "@/components/ui/button";
import { useAdminHostClusterHealth } from "../hooks/use-admin-host-cluster-health";
import { CHECK_STATUS_TONE } from "../lib/check-status";

// Mirrors host-cluster-health.service.ts HealthCheck; openapi-fetch widens
// nested unions to `string`, so we narrow here at the consumer boundary.
type HealthCheck = { name: string; status: CheckStatus; detail?: string };

export function HealthPanel({ hostClusterId }: { hostClusterId: string }) {
  const query = useAdminHostClusterHealth(hostClusterId);
  const checks: HealthCheck[] = (query.data?.checks ?? []) as HealthCheck[];

  return (
    <section className="bg-card space-y-3 rounded-lg border p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[14px] font-semibold">Health</h2>
        <Button
          variant="ghost"
          size="sm"
          className="h-7"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          <RefreshCw
            className={`mr-1 h-3 w-3 ${query.isFetching ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
      </div>
      <HealthBody
        isLoading={query.isLoading}
        isError={query.isError}
        checks={checks}
      />
    </section>
  );
}

function HealthBody({
  isLoading,
  isError,
  checks,
}: {
  isLoading: boolean;
  isError: boolean;
  checks: HealthCheck[];
}) {
  if (isLoading) {
    return <p className="text-muted-foreground text-[11.5px]">checking...</p>;
  }
  if (isError) {
    return (
      <p className="text-destructive text-[11.5px]">failed to fetch health</p>
    );
  }
  if (checks.length === 0) {
    return <p className="text-muted-foreground text-[11.5px]">no checks</p>;
  }
  return (
    <ul className="space-y-1.5">
      {checks.map((c) => (
        <li
          key={c.name}
          className="flex items-center justify-between gap-3 text-[12px]"
        >
          <span className="flex items-center gap-2">
            <span
              className={`inline-block h-2 w-2 rounded-full ${STATUS_TONE_DOT[CHECK_STATUS_TONE[c.status]]}`}
            />
            <span className="font-medium">{c.name}</span>
          </span>
          {c.detail && (
            <span className="text-muted-foreground font-mono text-[11px]">
              {c.detail}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
