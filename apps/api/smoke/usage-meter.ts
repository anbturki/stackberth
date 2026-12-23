// Smoke for the reserved usage math. Pure (no DB/network), so it
// always runs. Pins that sumReservedUsage sums allocated-size x hours-live-in-
// window correctly: whole-window vs partial overlap, the deploy-path defaults
// when cpu/memory/replicas are null, the replicas multiplier, that a service
// first live after the window contributes nothing, and that `asOf` caps an
// active service at the present (usage-to-date, not the full-window projection).
// Guards the accounting the Usage page + get_usage MCP tool bill on.

import type { ServiceAllocationInterval } from "@aliturki/stackberth-db";
import { sumReservedUsage } from "../src/services/meter/synthesized";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function approx(actual: number, expected: number, msg: string): void {
  const ok = Math.abs(actual - expected) < 1e-6;
  assert(ok, `${msg}: expected ~${expected}, got ${actual}`);
}

const HOUR_MS = 3_600_000;
const MiB = 1024 * 1024;
const start = new Date("2026-07-01T00:00:00Z");
const end = new Date("2026-07-02T00:00:00Z"); // 24h window
const window = { start, end };

function interval(
  over: Partial<ServiceAllocationInterval>,
): ServiceAllocationInterval {
  return {
    serviceId: "svc",
    projectId: "prj",
    cpu: null,
    memory: null,
    replicas: null,
    activeStart: start,
    activeEnd: null,
    ...over,
  };
}

async function main() {
  console.log("[1] whole-window, explicit size, 2 replicas ...");
  // 1 vCPU x 2 x 24h = 48 vcpu-hr; 512Mi x 2 = 1GiB x 24h byte-hours.
  const a = sumReservedUsage(
    [
      interval({
        cpu: "1",
        memory: "512Mi",
        replicas: 2,
        activeStart: new Date(start.getTime() - HOUR_MS), // clamps to window.start
      }),
    ],
    window,
    end, // asOf = window end: active service counts the whole window
  );
  approx(a.computeVcpuHours, 48, "compute A");
  approx(a.memoryByteHours, 512 * MiB * 2 * 24, "memory A");

  console.log("[2] defaults (null size) + partial 12h overlap ...");
  // 50m default = 0.05 vCPU x 1 x 12h = 0.6; 512Mi default x 12h.
  const b = sumReservedUsage(
    [interval({ activeEnd: new Date(start.getTime() + 12 * HOUR_MS) })],
    window,
    end,
  );
  approx(b.computeVcpuHours, 0.6, "compute B (defaults)");
  approx(b.memoryByteHours, 512 * MiB * 12, "memory B (defaults)");

  console.log("[3] first live after the window -> zero ...");
  const c = sumReservedUsage(
    [interval({ activeStart: new Date(end.getTime() + HOUR_MS) })],
    window,
    end,
  );
  approx(c.computeVcpuHours, 0, "compute C (out of window)");
  approx(c.memoryByteHours, 0, "memory C (out of window)");

  console.log("[4] sum across all three ...");
  const all = sumReservedUsage(
    [
      interval({
        cpu: "1",
        memory: "512Mi",
        replicas: 2,
        activeStart: new Date(start.getTime() - HOUR_MS),
      }),
      interval({ activeEnd: new Date(start.getTime() + 12 * HOUR_MS) }),
      interval({ activeStart: new Date(end.getTime() + HOUR_MS) }),
    ],
    window,
    end,
  );
  approx(all.computeVcpuHours, 48.6, "compute total");
  approx(
    all.memoryByteHours,
    512 * MiB * 2 * 24 + 512 * MiB * 12,
    "memory total",
  );

  console.log(
    "[5] asOf caps an active service at the present (usage-to-date) ...",
  );
  // Active (activeEnd null) since window start, but only 6h have elapsed: counts
  // 6h, not the full 24h window. 1 vCPU x 6h = 6; 512Mi x 6h byte-hours.
  const asOf6h = new Date(start.getTime() + 6 * HOUR_MS);
  const d = sumReservedUsage(
    [interval({ cpu: "1", memory: "512Mi", replicas: 1 })],
    window,
    asOf6h,
  );
  approx(d.computeVcpuHours, 6, "compute D (asOf cap)");
  approx(d.memoryByteHours, 512 * MiB * 6, "memory D (asOf cap)");

  console.log("");
  console.log("OK - usage-meter smoke (5/5 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
