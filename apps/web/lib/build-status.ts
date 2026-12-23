import { TERMINAL_BUILD_JOB_STATUSES } from "@aliturki/stackberth-common/schemas";

const TERMINAL_SET = new Set<string>(TERMINAL_BUILD_JOB_STATUSES);

export function isTerminalBuildStatus(status: string): boolean {
  return TERMINAL_SET.has(status);
}
