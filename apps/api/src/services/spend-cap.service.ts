// Org-scoped spend caps (Vercel spend-management model). A cap is
// the tenant's own opt-in ceiling on a meter, distinct from the plan grant. This
// service owns: setting/clearing a cap, the read views the Usage page shows, and
// the periodic evaluate-and-notify the reconcile drives. Alerts have no delivery
// channel yet, so a crossing emits a structured server log (SRE-read, never
// surfaced verbatim) once per window; the pause decision is handed back to the
// reconcile, which owns the scale-to-zero action.

import type { MeterKind } from "@aliturki/stackberth-common/constants";
import {
  evaluateSpendCap,
  type OrgId,
  type SpendCapEvaluation,
  type SpendCapInput,
  type SpendCapView,
  toSpendCapView,
} from "@aliturki/stackberth-common/schemas";
import { type SpendCapRow, spendCapsRepository } from "@aliturki/stackberth-db";

// A cap's evaluation plus the identity the reconcile needs to act (mark the
// alert as sent, pause the meter's workloads).
export type SpendCapDecision = SpendCapEvaluation & {
  id: string;
  meterKind: MeterKind;
};

function usedFor(
  used: Partial<Record<MeterKind, number>>,
  kind: MeterKind,
): number {
  return used[kind] ?? 0;
}

// A stored notified-threshold only counts if it belongs to the current window;
// an older stamp means the cap rolled into a fresh window un-notified.
function notifiedThisWindow(
  row: SpendCapRow,
  windowStart: Date,
): number | null {
  if (row.notifiedThreshold === null) return null;
  if (!row.notifiedWindowStart) return null;
  return row.notifiedWindowStart.getTime() === windowStart.getTime()
    ? row.notifiedThreshold
    : null;
}

export const spendCapService = {
  async set(orgId: OrgId, input: SpendCapInput): Promise<SpendCapRow> {
    return spendCapsRepository.upsert({
      organizationId: orgId,
      meterKind: input.meterKind,
      capAmount: input.capAmount,
      pauseAtCap: input.pauseAtCap,
    });
  },

  async clear(orgId: OrgId, meterKind: MeterKind): Promise<boolean> {
    return spendCapsRepository.deleteByMeter(orgId, meterKind);
  },

  // Read views for the Usage page / get_usage: the configured caps combined with
  // the already-measured usage. No side effects (a read never alerts).
  async viewsFor(
    orgId: OrgId,
    used: Partial<Record<MeterKind, number>>,
  ): Promise<SpendCapView[]> {
    const rows = await spendCapsRepository.listByOrg(orgId);
    return rows.map((row) =>
      toSpendCapView(
        {
          meterKind: row.meterKind,
          capAmount: row.capAmount,
          pauseAtCap: row.pauseAtCap,
        },
        usedFor(used, row.meterKind),
      ),
    );
  },

  // Evaluate every cap for the org against the window's usage and return the
  // decisions (incl. shouldPause) for the reconcile to act on. When `notify` is
  // set, also emit a deduped alert for any newly-crossed threshold and record it
  // so the next poll does not repeat it; `notify: false` is a side-effect-free
  // read (dry-run preview). The caller supplies `used` so the same measurement
  // backs the alert and the pause.
  async evaluateAndNotify(
    orgId: OrgId,
    used: Partial<Record<MeterKind, number>>,
    windowStart: Date,
    opts: { notify: boolean },
  ): Promise<SpendCapDecision[]> {
    const rows = await spendCapsRepository.listByOrg(orgId);
    const decisions: SpendCapDecision[] = [];
    for (const row of rows) {
      const evaluation = evaluateSpendCap(usedFor(used, row.meterKind), row);
      decisions.push({
        ...evaluation,
        id: row.id,
        meterKind: row.meterKind,
      });
      if (!opts.notify) continue;

      const alreadyNotified = notifiedThisWindow(row, windowStart);
      if (
        evaluation.crossedThreshold !== null &&
        (alreadyNotified === null ||
          evaluation.crossedThreshold > alreadyNotified)
      ) {
        console.info(
          `[spend-cap] org=${orgId} meter=${row.meterKind} crossed=${evaluation.crossedThreshold}% pct=${evaluation.pct} pause=${evaluation.shouldPause}`,
        );
        await spendCapsRepository.markNotified(
          row.id,
          evaluation.crossedThreshold,
          windowStart,
        );
      }
    }
    return decisions;
  },
};
