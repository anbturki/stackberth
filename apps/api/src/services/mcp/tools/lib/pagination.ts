export const LIMIT_DEFAULT = 30;
export const LIMIT_MAX = 200;

export function clampLimit(requested?: number): number {
  if (requested === undefined || !Number.isFinite(requested) || requested < 1) {
    return LIMIT_DEFAULT;
  }
  return Math.min(Math.trunc(requested), LIMIT_MAX);
}

export const LOG_LINES_DEFAULT = 200;
export const LOG_LINES_MAX = 2000;

export function clampLogLines(requested?: number): number {
  if (requested === undefined || !Number.isFinite(requested) || requested < 1) {
    return LOG_LINES_DEFAULT;
  }
  return Math.min(Math.trunc(requested), LOG_LINES_MAX);
}
