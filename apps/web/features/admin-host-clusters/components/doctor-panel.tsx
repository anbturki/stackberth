"use client";

import {
  type CheckStatus,
  DOCTOR_CATEGORIES,
  type DoctorCategory,
} from "@aliturki/stackberth-common/constants";
import { RefreshCw, Stethoscope } from "lucide-react";
import { useState } from "react";
import { STATUS_TONE_DOT } from "@/components/common/status-tone";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  useAdminHostClusterDoctor,
  useRemediateAdminHostCluster,
} from "../hooks/use-admin-host-cluster-doctor";
import { CHECK_STATUS_TONE } from "../lib/check-status";

// openapi-fetch widens the nested union fields to `string`, so we narrow at the
// consumer boundary against the shared DoctorReport contract.
type DoctorCheck = {
  category: DoctorCategory;
  name: string;
  status: CheckStatus;
  detail?: string;
  remediation?: string;
};

const CATEGORY_LABEL: Record<DoctorCategory, string> = {
  config: "Platform config",
  reach: "Cluster reach",
  addons: "Core addons",
};

export function DoctorPanel({ hostClusterId }: { hostClusterId: string }) {
  const query = useAdminHostClusterDoctor(hostClusterId);
  const remediate = useRemediateAdminHostCluster(hostClusterId);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const checks = (query.data?.checks ?? []) as DoctorCheck[];
  const status = query.data?.status as CheckStatus | undefined;

  return (
    <section className="bg-card space-y-3 rounded-lg border p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold">
          <Stethoscope className="h-3.5 w-3.5" />
          Diagnostics
          {status && (
            <span
              className={`inline-block h-2 w-2 rounded-full ${STATUS_TONE_DOT[CHECK_STATUS_TONE[status]]}`}
            />
          )}
        </h2>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="h-7"
            disabled={query.isFetching || remediate.isPending}
            onClick={() => query.refetch()}
          >
            <RefreshCw
              className={`mr-1 h-3 w-3 ${query.isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7"
            disabled={remediate.isPending || query.isLoading}
            onClick={() => setConfirmOpen(true)}
          >
            {remediate.isPending ? "Remediating..." : "Remediate"}
          </Button>
        </div>
      </div>

      <DoctorBody
        isLoading={query.isLoading}
        isError={query.isError}
        checks={checks}
      />

      {remediate.isError && (
        <p className="text-destructive text-[11.5px]">
          remediation failed; refresh to see current state
        </p>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Run remediation?"
        description="Reinstalls any missing core addons, reprovisions the tunnel connector (tunnel-mode clusters), and resyncs the app-DNS wildcard for this cluster. Safe to re-run; config-secret gaps stay advisory."
        confirmLabel="Remediate"
        pending={remediate.isPending}
        onConfirm={() => {
          remediate.mutate();
          setConfirmOpen(false);
        }}
      />
    </section>
  );
}

function DoctorBody({
  isLoading,
  isError,
  checks,
}: {
  isLoading: boolean;
  isError: boolean;
  checks: DoctorCheck[];
}) {
  if (isLoading) {
    return <p className="text-muted-foreground text-[11.5px]">diagnosing...</p>;
  }
  if (isError) {
    return <p className="text-destructive text-[11.5px]">failed to diagnose</p>;
  }
  if (checks.length === 0) {
    return <p className="text-muted-foreground text-[11.5px]">no checks</p>;
  }
  return (
    <div className="space-y-3">
      {DOCTOR_CATEGORIES.map((category) => {
        const rows = checks.filter((c) => c.category === category);
        if (rows.length === 0) return null;
        return (
          <div key={category} className="space-y-1.5">
            <h3 className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
              {CATEGORY_LABEL[category]}
            </h3>
            <ul className="space-y-1.5">
              {rows.map((c) => (
                <li key={c.name} className="text-[12px]">
                  <div className="flex items-center justify-between gap-3">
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
                  </div>
                  {c.status !== "ok" && c.remediation && (
                    <p className="text-muted-foreground mt-0.5 pl-4 text-[11px]">
                      {c.remediation}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
