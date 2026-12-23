import type { MeterKind } from "@aliturki/stackberth-common/constants";
import type { OrgId } from "@aliturki/stackberth-common/schemas";

// What a meter source needs to compute a subject's quantities. The subject is
// an org (a tenant workspace); the window bounds the rollup. Half-open
// [start, end): usage that falls inside it is counted. `asOf` (= min(now,
// window.end)) caps ongoing reservations at the present, so an in-progress
// window reports usage-to-date rather than the full-window projection; at window
// close asOf === window.end and the full reservation is counted (billing).
export type MeterContext = {
  orgId: OrgId;
  window: { start: Date; end: Date };
  asOf: Date;
};

// The measured quantity for one meter over the window. Two distinct "no number"
// signals, both surfaced upstream as an "unmetered" MeterView (never a fabricated
// 0): a kind ABSENT from a source's result map = no data source wired yet; an
// explicit null = a source owns the kind but had no reading this window. Today
// only absence occurs; null is the seam for a source that can be present-but-dry.
export type MeterReading = { used: number } | null;

// A meter source produces one or more meter kinds in a single pass, keyed by
// kind. compute + memory share one source (one query yields both), so the source
// - not a per-kind resolver - is the unit, avoiding a duplicate fetch. Callers
// depend on this interface + the registry, never a concrete source; adding a
// source (egress, object-storage) is a new file + one array entry with no edits
// to existing sources. A kind's canonical unit is
// intrinsic (METER_KIND_UNITS), not carried here.
export interface MeterSource {
  readonly kinds: readonly MeterKind[];
  resolve(ctx: MeterContext): Promise<Partial<Record<MeterKind, MeterReading>>>;
}
