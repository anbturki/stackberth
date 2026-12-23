import { METER_KIND } from "@aliturki/stackberth-common/constants";
import {
  cpuToMillicores,
  memoryToMi,
} from "@aliturki/stackberth-common/schemas";
import {
  DEFAULT_LIMITS_MEMORY,
  DEFAULT_REPLICAS,
  DEFAULT_REQUESTS_CPU,
} from "@aliturki/stackberth-core/manifest";
import {
  type ServiceAllocationInterval,
  usageRepository,
} from "@aliturki/stackberth-db";
import type { MeterContext, MeterSource } from "./types";

const MI_TO_BYTES = 1024 * 1024;
const MS_PER_HOUR = 3_600_000;

export type ReservedUsage = {
  computeVcpuHours: number;
  memoryByteHours: number;
};

// Pure reserved accounting: for each service, allocated size x the hours it was
// live inside the window up to `asOf`, summed. No IO, so it is unit-tested
// directly (smoke: usage-meter). Allocated size uses the exact deploy-path
// defaults (single-sourced from @aliturki/stackberth-core/manifest) so it matches what
// actually deployed; memory request == limit, cpu billed on the request
// (the Porter/Northflank reserved model). `asOf` (= min(now, window.end))
// bounds an active service to the present, so a mid-window reading is usage-to-
// date, not the full-window projection; at close asOf === window.end and the
// full reservation is billed. Known approximations: current
// desired size not per-deploy history; scale-to-zero idle not deducted.
export function sumReservedUsage(
  intervals: readonly ServiceAllocationInterval[],
  window: { start: Date; end: Date },
  asOf: Date,
): ReservedUsage {
  let computeVcpuHours = 0;
  let memoryByteHours = 0;
  for (const it of intervals) {
    const start = it.activeStart > window.start ? it.activeStart : window.start;
    const rawEnd = it.activeEnd ?? window.end;
    const end = rawEnd < asOf ? rawEnd : asOf;
    const hours = (end.getTime() - start.getTime()) / MS_PER_HOUR;
    if (hours <= 0) continue;
    const replicas = it.replicas ?? DEFAULT_REPLICAS;
    const vcpu =
      (cpuToMillicores(it.cpu ?? DEFAULT_REQUESTS_CPU) / 1000) * replicas;
    const bytes =
      memoryToMi(it.memory ?? DEFAULT_LIMITS_MEMORY) * MI_TO_BYTES * replicas;
    computeVcpuHours += vcpu * hours;
    memoryByteHours += bytes * hours;
  }
  return { computeVcpuHours, memoryByteHours };
}

async function loadReservedUsage(ctx: MeterContext): Promise<ReservedUsage> {
  const intervals = await usageRepository.allocationIntervals(
    ctx.orgId,
    ctx.window,
  );
  return sumReservedUsage(intervals, ctx.window, ctx.asOf);
}

// One query yields both compute and memory, so they are one source.
export const synthesizedReservedSource: MeterSource = {
  kinds: [METER_KIND.compute, METER_KIND.memory],
  async resolve(ctx) {
    const { computeVcpuHours, memoryByteHours } = await loadReservedUsage(ctx);
    return {
      [METER_KIND.compute]: { used: computeVcpuHours },
      [METER_KIND.memory]: { used: memoryByteHours },
    };
  },
};
