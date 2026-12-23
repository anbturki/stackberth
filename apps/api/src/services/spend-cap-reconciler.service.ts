// Spend-cap enforcement (the Denial-of-Wallet defense). For an
// org: measure the window's usage, evaluate its caps, and if any capped meter is
// at its cap AND the tenant opted into pausing, stop the workspace's apps by
// setting each service's `paused` desired state and re-applying (replicas 0, HPA
// pruned); resume when the breach clears. dryRun computes the plan and mutates
// nothing. Mirrors the capacity reconciler's shape: an on-demand admin trigger
// today (default OFF - nothing runs on a timer yet), with an opt-in periodic tick
// as a pure add later.

import type { MeterKind } from "@aliturki/stackberth-common/constants";
import type { OrgId } from "@aliturki/stackberth-common/schemas";
import {
  servicesRepository,
  spendCapsRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { serviceDeployService } from "./service-deploy.service";
import { spendCapService } from "./spend-cap.service";
import { resolveWorkspaceUsed } from "./workspace-usage-resolve";

export type SpendCapServiceRef = { serviceId: string; slug: string };

export type SpendCapReconcileResult = {
  orgId: string;
  provisioned: boolean;
  shouldPause: boolean;
  breachedMeters: MeterKind[];
  toPause: SpendCapServiceRef[];
  toResume: SpendCapServiceRef[];
  dryRun: boolean;
};

// Pure: which services flip this run. When the workspace should pause, every
// not-yet-paused service is stopped; when it should not, every paused service is
// resumed. A service already in the target state is left untouched (idempotent).
export function planPauseResume(
  services: readonly { id: string; slug: string; paused: boolean }[],
  shouldPause: boolean,
): { toPause: SpendCapServiceRef[]; toResume: SpendCapServiceRef[] } {
  const toPause: SpendCapServiceRef[] = [];
  const toResume: SpendCapServiceRef[] = [];
  for (const s of services) {
    if (shouldPause && !s.paused)
      toPause.push({ serviceId: s.id, slug: s.slug });
    else if (!shouldPause && s.paused)
      toResume.push({ serviceId: s.id, slug: s.slug });
  }
  return { toPause, toResume };
}

export async function reconcileSpendCapsForOrg(
  orgId: OrgId,
  opts: { dryRun: boolean },
  now: Date = new Date(),
): Promise<SpendCapReconcileResult> {
  const base = {
    orgId,
    provisioned: false,
    shouldPause: false,
    breachedMeters: [] as MeterKind[],
    toPause: [] as SpendCapServiceRef[],
    toResume: [] as SpendCapServiceRef[],
    dryRun: opts.dryRun,
  };

  const resolved = await resolveWorkspaceUsed(orgId, now);
  if (!resolved) return base;

  const decisions = await spendCapService.evaluateAndNotify(
    orgId,
    resolved.used,
    resolved.bounds.start,
    { notify: !opts.dryRun },
  );
  const shouldPause = decisions.some((d) => d.shouldPause);
  const breachedMeters = decisions
    .filter((d) => d.shouldPause)
    .map((d) => d.meterKind);

  // Only services with a built image can be re-applied; the rest have never
  // deployed, so there is nothing running to pause.
  const services = (await servicesRepository.listByOrg(orgId)).filter(
    (s) => s.imageRef,
  );
  const { toPause, toResume } = planPauseResume(services, shouldPause);

  if (!opts.dryRun) {
    for (const ref of [...toPause, ...toResume]) {
      const pause = toPause.includes(ref);
      try {
        await servicesRepository.setPaused(ref.serviceId, orgId, pause);
        await serviceDeployService.reapply(orgId, ref.serviceId);
      } catch (err) {
        console.warn(
          `[spend-cap] reapply failed org=${orgId} service=${ref.slug} pause=${pause}: ${errorMessage(err)}`,
        );
      }
    }
  }

  return {
    ...base,
    provisioned: true,
    shouldPause,
    breachedMeters,
    toPause,
    toResume,
  };
}

// Every org that has at least one cap, for the (future) periodic sweep and the
// admin "reconcile all" trigger.
export async function orgsWithSpendCaps(): Promise<OrgId[]> {
  const rows = await spendCapsRepository.listAll();
  return [...new Set(rows.map((r) => r.organizationId))] as OrgId[];
}
