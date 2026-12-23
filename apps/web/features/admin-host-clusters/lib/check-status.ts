import type { CheckStatus } from "@aliturki/stackberth-common/constants";
import type { StatusTone } from "@/components/common/status-tone";

export const CHECK_STATUS_TONE: Record<CheckStatus, StatusTone> = {
  ok: "ok",
  progressing: "info",
  warn: "warn",
  fail: "err",
};

// Banner headline per verdict. progressing reads as activity, not a problem:
// the cluster is converging on its own and needs no operator.
export const CHECK_STATUS_HEADLINE: Record<CheckStatus, string> = {
  ok: "Cluster healthy",
  progressing: "Cluster is connecting",
  warn: "Cluster health warning",
  fail: "Cluster health failing",
};

// Worst-first, so one broken node is never masked by a cheerful joining one.
const SEVERITY: readonly CheckStatus[] = ["fail", "warn", "progressing"];

export function worstStatus(
  statuses: readonly CheckStatus[],
): CheckStatus | null {
  return SEVERITY.find((s) => statuses.includes(s)) ?? null;
}
