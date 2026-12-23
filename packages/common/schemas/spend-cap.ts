import { z } from "zod";
import {
  METER_KIND_UNITS,
  METER_KINDS,
  type MeterKind,
  type MeterUnit,
  SPEND_CAP_ALERT_THRESHOLDS,
  type SpendCapAlertThreshold,
} from "../constants";

// A tenant's self-imposed spend cap on one meter (Vercel spend-management model:
// opt-in per-meter ceiling, distinct from the plan grant - the grant is what the
// plan entitles you to, the cap is where YOU choose to stop). `capAmount` is in
// the meter's CANONICAL unit (METER_KIND_UNITS), matching MeterView.limit so the
// UI converts once. `pauseAtCap` gates the scale-to-zero stop action and defaults
// to the safe off: a cap only alerts unless the tenant opts into pausing. Shared
// by the HTTP body and the set_spend_cap MCP tool so web and agents validate
// identically.
export const spendCapInputSchema = z.object({
  meterKind: z.enum(METER_KINDS),
  capAmount: z.number().positive(),
  pauseAtCap: z.boolean().default(false),
});
export type SpendCapInput = z.infer<typeof spendCapInputSchema>;

// Server-produced read view of one active cap for the current window: the
// configured cap plus how far the tenant is into it. `pct` is unclamped (a cap
// can be exceeded when pauseAtCap is off - showing 120% is honest); the UI clamps
// the ring fill. `crossedThreshold` is the highest SPEND_CAP_ALERT_THRESHOLDS
// value reached this window (null = none). Surfaced on the Usage page + get_usage.
export type SpendCapView = {
  meterKind: MeterKind;
  unit: MeterUnit;
  capAmount: number;
  pauseAtCap: boolean;
  used: number;
  pct: number;
  crossedThreshold: SpendCapAlertThreshold | null;
  atCap: boolean;
};

// The evaluation of a cap against measured usage. `shouldPause` is the decision
// the scale-to-zero reconcile consumes (at the cap AND the tenant opted in);
// `crossedThreshold` drives the (deduped) alert. Pure - the single derivation the
// read view and the reconcile share so what a tenant sees and what fires agree.
export type SpendCapEvaluation = {
  pct: number;
  crossedThreshold: SpendCapAlertThreshold | null;
  atCap: boolean;
  shouldPause: boolean;
};

const PCT = 100;

// Highest alert threshold at or below the current fill (null when under the
// first). Ordered set, so a simple scan finds the top one crossed.
export function highestThresholdCrossed(
  pct: number,
): SpendCapAlertThreshold | null {
  let hit: SpendCapAlertThreshold | null = null;
  for (const t of SPEND_CAP_ALERT_THRESHOLDS) {
    if (pct >= t) hit = t;
  }
  return hit;
}

export function evaluateSpendCap(
  used: number,
  cap: { capAmount: number; pauseAtCap: boolean },
): SpendCapEvaluation {
  const pct = cap.capAmount > 0 ? (used / cap.capAmount) * PCT : 0;
  const atCap = used >= cap.capAmount;
  return {
    pct: Math.round(pct),
    crossedThreshold: highestThresholdCrossed(pct),
    atCap,
    shouldPause: atCap && cap.pauseAtCap,
  };
}

// Assemble a read view for one configured cap from its measured usage. `used`
// defaults to 0 for a meter with no reading this window (e.g. a cap set on a kind
// whose sampler is not wired yet) so the cap is still shown, at 0%.
export function toSpendCapView(
  cap: { meterKind: MeterKind; capAmount: number; pauseAtCap: boolean },
  used: number,
): SpendCapView {
  const evaluation = evaluateSpendCap(used, cap);
  return {
    meterKind: cap.meterKind,
    unit: METER_KIND_UNITS[cap.meterKind],
    capAmount: cap.capAmount,
    pauseAtCap: cap.pauseAtCap,
    used,
    pct: evaluation.pct,
    crossedThreshold: evaluation.crossedThreshold,
    atCap: evaluation.atCap,
  };
}
