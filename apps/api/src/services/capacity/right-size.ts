// Pure right-sizing decision: turn a KRR recommendation into a new cpu/memory
// sizing patch for a service, honoring the capacity core principle
// (overcommit CPU never memory: CPU request only + no CPU limit; memory
// request==limit) plus floors, ceilings, and a hysteresis band so small KRR
// deltas don't churn the fleet. No I/O - unit-testable.
//
// KRR's simple strategy emits CPU as a p95 in cores and memory as peak+15% in
// bytes; "?"/null mean uncomputable (an HPA owns CPU, or too little history) and
// leave that resource untouched. The current baseline comes from the scan's live
// pod allocations, so a resize only fires when the running pod is actually off.

import {
  cpuToMillicores,
  memoryToMi,
  type ResolvedNamespacePlan,
} from "@aliturki/stackberth-common/schemas";
import type { k8s } from "@aliturki/stackberth-core/clients";

const CPU_FLOOR_MILLICORES = 10;
// Absolute service schema cap; the per-tier ceiling (ceilingFromPlan) is tighter.
const CPU_CEIL_MILLICORES = 64_000; // 64 cores
const MEMORY_FLOOR_MI = 64;
const MEMORY_CEIL_MI = 128 * 1024; // 128Gi
// Snap CPU to a 5m grid and memory up to a 16Mi grid: tidy values that stop
// sub-grid jitter from re-triggering a resize on every scan.
const CPU_GRID_MILLICORES = 5;
const MEMORY_GRID_MI = 16;
const BYTES_PER_MI = 1024 * 1024;
// Only act when the proposal moves at least 20% off the live value (or the pod
// was never sized). Below that the churn isn't worth an in-place resize.
const HYSTERESIS_RATIO = 0.2;

export type SizingPatch = {
  cpu?: string;
  memory?: string;
};

export type SizingDecision = {
  patch: SizingPatch;
  changed: boolean;
};

// Per-tenant ceiling the right-sizer must not recommend above, in the
// right-sizer's own units. min(absolute schema cap, tier envelope).
export type SizingCeiling = { cpuMillicores: number; memoryMi: number };

// The tier ceiling from the namespace plan, in millicores/Mi, capped by the
// absolute schema maxima. Defense-in-depth: the ResourceQuota is the
// authoritative backstop (apiserver-enforced, incl. on the resize subresource
// per KEP-1287); this stops the sizer from ever proposing above the tier.
export function ceilingFromPlan(plan: ResolvedNamespacePlan): SizingCeiling {
  return {
    cpuMillicores: Math.min(
      CPU_CEIL_MILLICORES,
      cpuToMillicores(plan.container.maxCpu),
    ),
    memoryMi: Math.min(MEMORY_CEIL_MI, memoryToMi(plan.container.maxMemory)),
  };
}

export function decideServiceSizing(
  scan: k8s.KrrResourceScan,
  ceiling: SizingCeiling,
): SizingDecision {
  const patch: SizingPatch = {};

  const recCpuCores = positiveNumber(scan.recommended.requests.cpu?.value);
  if (recCpuCores !== null) {
    const proposedM = clamp(
      snap(recCpuCores * 1000, CPU_GRID_MILLICORES),
      CPU_FLOOR_MILLICORES,
      ceiling.cpuMillicores,
    );
    const currentCpuCores = positiveNumber(
      scan.object.allocations.requests.cpu,
    );
    const currentM =
      currentCpuCores !== null ? Math.round(currentCpuCores * 1000) : null;
    if (movedEnough(currentM, proposedM)) patch.cpu = `${proposedM}m`;
  }

  const recMemBytes = positiveNumber(scan.recommended.requests.memory?.value);
  if (recMemBytes !== null) {
    const proposedMi = clamp(
      snapUp(Math.ceil(recMemBytes / BYTES_PER_MI), MEMORY_GRID_MI),
      MEMORY_FLOOR_MI,
      ceiling.memoryMi,
    );
    const currentMemBytes = positiveNumber(
      scan.object.allocations.requests.memory,
    );
    const currentMi =
      currentMemBytes !== null
        ? Math.ceil(currentMemBytes / BYTES_PER_MI)
        : null;
    if (movedEnough(currentMi, proposedMi)) patch.memory = `${proposedMi}Mi`;
  }

  return {
    patch,
    changed: patch.cpu !== undefined || patch.memory !== undefined,
  };
}

function positiveNumber(
  v: k8s.KrrRecommendationValue | undefined,
): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

function movedEnough(current: number | null, proposed: number): boolean {
  if (current === null || current <= 0) return true;
  return Math.abs(proposed - current) / current >= HYSTERESIS_RATIO;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function snap(v: number, grid: number): number {
  return Math.max(grid, Math.round(v / grid) * grid);
}

function snapUp(v: number, grid: number): number {
  return Math.max(grid, Math.ceil(v / grid) * grid);
}
