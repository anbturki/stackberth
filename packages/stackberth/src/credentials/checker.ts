import type { CheckResult } from "../settings.js";
import type { ProviderRequest } from "./provider-request.js";

export type Checker<Settings> = (
  settings: Settings,
  request: ProviderRequest,
  signal: AbortSignal,
) => Promise<CheckResult<Extract<keyof Settings, string>>[]>;

export const ACCEPTED = { kind: "accepted" } as const;

export function refused<Field extends string>(field: Field, message: string) {
  return { kind: "refused", field, message } as const;
}

export function notChecked(message: string) {
  return { kind: "not-checked", message } as const;
}
