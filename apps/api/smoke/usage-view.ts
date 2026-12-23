// Smoke for the pure Usage-view derivations that decide what a tenant (and the
// get_usage MCP client) actually SEE: assembleMeterViews (metered/unmetered
// discrimination, uncapped, pct/overage, the ok/near/over thresholds incl. the
// exact-at-limit boundary), countMetersNearLimit, and the UTC reset window.
// Pure (no DB/network), so it always runs. Pins the status boundaries so a change
// to the near/over rule can never silently drift the pills, tiles, or MCP output.

import {
  METER_KIND,
  METER_NEAR_LIMIT_PCT,
  METER_STATUS,
} from "@aliturki/stackberth-common/constants";
import type {
  MeteredGrant,
  MeterView,
} from "@aliturki/stackberth-common/schemas";
import {
  assembleMeterViews,
  countMetersNearLimit,
} from "@aliturki/stackberth-common/schemas";
import { resolveUsageWindow, windowHours } from "../src/lib/usage-window";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

// Typed fixture: the literal reset/enforcement values are checked against
// MeteredGrant at compile time, so a constant rename fails typecheck, not silently.
function grant(allowance: number): MeteredGrant {
  return {
    meterKind: METER_KIND.compute,
    allowance,
    resetPeriod: "month",
    preserveOverageAtReset: false,
    enforcement: "soft",
  };
}

function computeView(
  views: MeterView[],
): Extract<MeterView, { state: "metered" }> {
  const v = views.find((m) => m.kind === METER_KIND.compute);
  assert(v, "compute view present");
  assert(v.state === "metered", "compute view metered");
  return v;
}

async function main() {
  console.log("[1] no readings, no grants -> every kind unmetered ...");
  const empty = assembleMeterViews({}, []);
  assert(
    empty.every((m) => m.state === "unmetered"),
    "all unmetered when nothing measured",
  );

  console.log(
    "[2] measured but ungranted -> uncapped (limit/pct null, ok) ...",
  );
  const uncapped = computeView(assembleMeterViews({ compute: 42 }, []));
  assert(uncapped.limit === null, "uncapped limit null");
  assert(uncapped.pct === null, "uncapped pct null");
  assert(uncapped.status === METER_STATUS.ok, "uncapped status ok");
  assert(uncapped.overage === 0, "uncapped overage 0");

  console.log("[3] below the near-limit threshold -> ok ...");
  const belowUsed = METER_NEAR_LIMIT_PCT - 1; // 79 of 100
  const ok = computeView(
    assembleMeterViews({ compute: belowUsed }, [grant(100)]),
  );
  assert(ok.pct === belowUsed, `ok pct ${belowUsed}`);
  assert(ok.status === METER_STATUS.ok, "below threshold is ok");

  console.log("[4] exactly at the near-limit threshold -> near-limit ...");
  const atThreshold = computeView(
    assembleMeterViews({ compute: METER_NEAR_LIMIT_PCT }, [grant(100)]),
  );
  assert(
    atThreshold.status === METER_STATUS["near-limit"],
    "exactly at threshold is near-limit",
  );

  console.log(
    "[5] used EXACTLY equals limit -> near-limit, not over (fix #2) ...",
  );
  const atLimit = computeView(
    assembleMeterViews({ compute: 100 }, [grant(100)]),
  );
  assert(
    atLimit.status === METER_STATUS["near-limit"],
    "used == limit stays near-limit (strict > for over-limit)",
  );
  assert(atLimit.pct === 100, "at-limit pct 100");
  assert(atLimit.overage === 0, "at-limit overage 0");

  console.log(
    "[6] over the limit -> over-limit, pct clamps to 100, overage ...",
  );
  const over = computeView(assembleMeterViews({ compute: 120 }, [grant(100)]));
  assert(over.status === METER_STATUS["over-limit"], "over the limit");
  assert(over.pct === 100, "over-limit pct clamps to 100");
  assert(over.overage === 20, "overage 20");

  console.log(
    "[7] zero allowance, any use -> over-limit, pct null, overage=used ...",
  );
  const zeroUsed = computeView(assembleMeterViews({ compute: 5 }, [grant(0)]));
  assert(
    zeroUsed.status === METER_STATUS["over-limit"],
    "zero-allowance use is over",
  );
  assert(zeroUsed.pct === null, "zero-allowance pct null (no divide by zero)");
  assert(zeroUsed.overage === 5, "zero-allowance overage = used");

  console.log("[8] zero allowance, zero use -> ok ...");
  const zeroIdle = computeView(assembleMeterViews({ compute: 0 }, [grant(0)]));
  assert(zeroIdle.status === METER_STATUS.ok, "zero-allowance idle is ok");
  assert(zeroIdle.overage === 0, "zero-allowance idle overage 0");

  console.log(
    "[9] countMetersNearLimit counts near + over, ignores ok/unmetered ...",
  );
  const mixed = assembleMeterViews(
    { compute: 100, memory: 120, "build-minutes": 1 },
    [grant(100), { ...grant(100), meterKind: METER_KIND.memory }],
  );
  assert(countMetersNearLimit(mixed) === 2, "near(compute) + over(memory) = 2");

  console.log("[10] month window is the exact UTC calendar month ...");
  const m = resolveUsageWindow("month", new Date("2026-07-11T13:37:00Z"));
  assert(m.start.toISOString() === "2026-07-01T00:00:00.000Z", "month start");
  assert(m.end.toISOString() === "2026-08-01T00:00:00.000Z", "month end");
  assert(windowHours(m) === 31 * 24, "July window is 744h");

  console.log("[11] day window is the exact UTC calendar day ...");
  const d = resolveUsageWindow("day", new Date("2026-07-11T13:37:00Z"));
  assert(d.start.toISOString() === "2026-07-11T00:00:00.000Z", "day start");
  assert(d.end.toISOString() === "2026-07-12T00:00:00.000Z", "day end");
  assert(windowHours(d) === 24, "day window is 24h");

  console.log("[12] week window starts Monday (ISO-8601) and spans 7d ...");
  const now = new Date("2026-07-11T13:37:00Z");
  const w = resolveUsageWindow("week", now);
  assert(w.start.getUTCDay() === 1, "week starts Monday");
  assert(windowHours(w) === 7 * 24, "week window is 168h");
  assert(w.start <= now && now < w.end, "now falls inside the week window");

  console.log("");
  console.log("OK - usage-view smoke (12/12 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
