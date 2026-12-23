import type { GrantResetPeriod } from "@aliturki/stackberth-common/constants";

// Half-open [start, end) usage window in UTC. resetsAt = end (when the current
// budget rolls over - the Usage page's "window resets <date>"). All metering is
// UTC (deploy/build timestamps are timestamptz; the platform reports in UTC).

export type UsageWindowBounds = { start: Date; end: Date };

const MS_PER_HOUR = 3_600_000;

// The current window for a reset period, computed from `now` (deterministic, so
// it is unit-testable). Exhaustive over GrantResetPeriod.
export function resolveUsageWindow(
  period: GrantResetPeriod,
  now: Date,
): UsageWindowBounds {
  const y = now.getUTCFullYear();
  const mo = now.getUTCMonth();
  const d = now.getUTCDate();
  switch (period) {
    case "day":
      return {
        start: new Date(Date.UTC(y, mo, d)),
        end: new Date(Date.UTC(y, mo, d + 1)),
      };
    case "week": {
      // ISO-8601 week starts Monday. getUTCDay: 0=Sun..6=Sat.
      const daysSinceMonday = (now.getUTCDay() + 6) % 7;
      return {
        start: new Date(Date.UTC(y, mo, d - daysSinceMonday)),
        end: new Date(Date.UTC(y, mo, d - daysSinceMonday + 7)),
      };
    }
    case "month":
      return {
        start: new Date(Date.UTC(y, mo, 1)),
        end: new Date(Date.UTC(y, mo + 1, 1)),
      };
    default: {
      const exhaustive: never = period;
      throw new Error(`unhandled reset period: ${String(exhaustive)}`);
    }
  }
}

export function windowHours(w: UsageWindowBounds): number {
  return (w.end.getTime() - w.start.getTime()) / MS_PER_HOUR;
}
