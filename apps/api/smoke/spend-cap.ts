// Smoke for the spend-cap evaluation. Pure (no DB/network), so it
// always runs. Pins the alert-threshold + pause decision the reconcile and the
// Usage page both derive from evaluateSpendCap: which of 50/75/100% is the
// highest crossed, that pct is unclamped past the cap, and that shouldPause fires
// only at the cap AND when the tenant opted in.

import {
  evaluateSpendCap,
  highestThresholdCrossed,
} from "@aliturki/stackberth-common/schemas";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function eq<T>(actual: T, expected: T, msg: string): void {
  assert(
    actual === expected,
    `${msg}: expected ${String(expected)}, got ${String(actual)}`,
  );
}

async function main() {
  console.log("[1] under the first threshold -> no crossing, no pause ...");
  const a = evaluateSpendCap(20, { capAmount: 100, pauseAtCap: true });
  eq(a.pct, 20, "pct A");
  eq(a.crossedThreshold, null, "crossed A");
  eq(a.atCap, false, "atCap A");
  eq(a.shouldPause, false, "pause A");

  console.log("[2] between 50 and 75 -> highest crossed is 50 ...");
  const b = evaluateSpendCap(60, { capAmount: 100, pauseAtCap: false });
  eq(b.crossedThreshold, 50, "crossed B");
  eq(b.atCap, false, "atCap B");

  console.log("[3] exactly at 75 -> 75 crossed (inclusive) ...");
  eq(highestThresholdCrossed(75), 75, "threshold at 75");
  eq(highestThresholdCrossed(74.9), 50, "threshold just under 75");

  console.log("[4] at the cap with pause opted in -> shouldPause ...");
  const d = evaluateSpendCap(100, { capAmount: 100, pauseAtCap: true });
  eq(d.crossedThreshold, 100, "crossed D");
  eq(d.atCap, true, "atCap D");
  eq(d.shouldPause, true, "pause D");

  console.log("[5] at the cap but pause off -> alerts, never pauses ...");
  const e = evaluateSpendCap(100, { capAmount: 100, pauseAtCap: false });
  eq(e.atCap, true, "atCap E");
  eq(e.shouldPause, false, "pause E");

  console.log("[6] over the cap -> pct unclamped, 100 crossed ...");
  const f = evaluateSpendCap(150, { capAmount: 100, pauseAtCap: true });
  eq(f.pct, 150, "pct F (unclamped)");
  eq(f.crossedThreshold, 100, "crossed F");
  eq(f.shouldPause, true, "pause F");

  console.log("");
  console.log("OK - spend-cap smoke (6/6 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
