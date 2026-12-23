"use client";

import type { CheckStatus } from "@aliturki/stackberth-common/constants";
import { AlertTriangle, Loader2 } from "lucide-react";
import { STATUS_TONE_PANEL } from "@/components/common/status-tone";
import { useAdminHostClusterHealth } from "../hooks/use-admin-host-cluster-health";
import {
  CHECK_STATUS_HEADLINE,
  CHECK_STATUS_TONE,
  worstStatus,
} from "../lib/check-status";

// openapi-fetch widens nested unions to `string`, so we narrow at the consumer
// boundary against host-cluster-health.service.ts HealthCheck.
type HealthCheck = { name: string; status: CheckStatus; detail?: string };

// Shown above the cluster detail page only when at least one check is not ok.
// HealthPanel always renders the full breakdown; this banner is the "look here"
// signal. A progressing-only verdict is informational - a spinner and
// "connecting", not a warning triangle - because the operator has nothing to do
// but wait for the join to finish.
export function HealthBanner({ hostClusterId }: { hostClusterId: string }) {
  const query = useAdminHostClusterHealth(hostClusterId);
  const checks: HealthCheck[] = (query.data?.checks ?? []) as HealthCheck[];
  const worst = worstStatus(checks.map((c) => c.status));
  if (!worst) return null;

  const offenders = checks.filter((c) => c.status === worst);
  const settling = worst === "progressing";
  const Icon = settling ? Loader2 : AlertTriangle;

  return (
    <div
      className={`flex items-start gap-2 rounded-md border p-3 ${STATUS_TONE_PANEL[CHECK_STATUS_TONE[worst]]}`}
    >
      <Icon
        className={`mt-0.5 h-4 w-4 shrink-0 ${settling ? "animate-spin" : ""}`}
      />
      <div className="space-y-1 text-[12.5px]">
        <p className="font-medium">{CHECK_STATUS_HEADLINE[worst]}</p>
        <ul className="text-[11.5px] opacity-90">
          {offenders.map((c) => (
            <li key={c.name}>
              <span className="font-medium">{c.name}</span>
              {c.detail ? ` - ${c.detail}` : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
