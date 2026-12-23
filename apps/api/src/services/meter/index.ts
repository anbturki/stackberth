import { buildMinutesSource } from "./build";
import { synthesizedReservedSource } from "./synthesized";
import type { MeterSource } from "./types";

// Registered meter sources: the additive hexagonal seam for metering. Each
// source produces one or more kinds in a single pass. A kind with no source is
// "unmetered" (no data source wired yet) and never fabricates a value.
//   Today: synthesized reserved (compute + memory, from desired state + our own
//       lifecycle timestamps) and build-minutes.
//   Later: egress + object-storage land as pure array inserts here - no edits to
//       existing sources.
// A coarser future port sits ABOVE this: swapping the whole meter store to
// OpenMeter/ClickHouse when event throughput hurts is a
// different axis and lands as its own seam, not by touching these sources.
const METER_SOURCES: readonly MeterSource[] = [
  synthesizedReservedSource,
  buildMinutesSource,
];

export function meterSources(): readonly MeterSource[] {
  return METER_SOURCES;
}

export type { MeterContext, MeterReading, MeterSource } from "./types";
