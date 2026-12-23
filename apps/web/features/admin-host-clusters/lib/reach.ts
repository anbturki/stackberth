import {
  CLUSTER_REACH_MODE_LABELS,
  CLUSTER_REACH_MODES,
} from "@aliturki/stackberth-common/constants";

// Split a free-text IP list (comma / whitespace separated) into the array the
// host-cluster schema validates.
export function splitIps(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const REACH_MODE_OPTIONS = CLUSTER_REACH_MODES.map((m) => ({
  value: m,
  label: CLUSTER_REACH_MODE_LABELS[m],
}));
