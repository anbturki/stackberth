// Shared resolution of an org's measured usage for the active window: org ->
// tenant -> active host (1:1) -> reset window -> per-meter used-to-date. Both the
// Usage page assembly (workspace-usage.service) and the spend-cap reconcile
// consume this, so the number a tenant sees and the number a cap evaluates
// against are the same. Returns null while the workspace is still provisioning
// (no active host), so callers render the "being provisioned" contract.

import type {
  GrantResetPeriod,
  MeterKind,
} from "@aliturki/stackberth-common/constants";
import type { OrgId } from "@aliturki/stackberth-common/schemas";
import {
  type HostClusterRow,
  hostClustersRepository,
  organizationsRepository,
} from "@aliturki/stackberth-db";
import { NotFoundError } from "../lib/errors";
import {
  resolveUsageWindow,
  type UsageWindowBounds,
} from "../lib/usage-window";
import { usageService } from "./usage.service";

// The whole-workspace window shown on the Usage page. Per-meter periods can
// diverge later; today every default grant resets monthly.
export const WORKSPACE_RESET_PERIOD: GrantResetPeriod = "month";

export type WorkspaceUsed = {
  cluster: HostClusterRow;
  bounds: UsageWindowBounds;
  asOf: Date;
  used: Partial<Record<MeterKind, number>>;
};

export async function resolveWorkspaceUsed(
  orgId: OrgId,
  now: Date,
): Promise<WorkspaceUsed | null> {
  const org = await organizationsRepository.getById(orgId);
  if (!org) throw new NotFoundError("Workspace");
  const cluster = await hostClustersRepository.getActiveByTenant(org.tenantId);
  if (!cluster) return null;

  const bounds = resolveUsageWindow(WORKSPACE_RESET_PERIOD, now);
  // Evaluate ongoing reservations up to the present (usage-to-date), while the
  // grant/limit stays the full-window budget. At window close now >= end, so
  // asOf === bounds.end and the full reservation is counted (billing).
  const asOf = now < bounds.end ? now : bounds.end;
  const readings = await usageService.readings(orgId, bounds, asOf);

  const used: Partial<Record<MeterKind, number>> = {};
  for (const [kind, reading] of Object.entries(readings)) {
    if (reading) used[kind as MeterKind] = reading.used;
  }
  return { cluster, bounds, asOf, used };
}
