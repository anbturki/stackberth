import {
  CHECK_TARGETS,
  type CheckReport,
  type CheckTarget,
} from "stackberth/settings";
import type { Errors } from "./draft";
import type { Step } from "./steps";

export type Notices = Partial<Record<CheckTarget, string>>;

export function stepOf(target: CheckTarget): Step {
  return target === "mail" ? "email" : "extras";
}

export function targetsOf(step: Step): CheckTarget[] {
  return CHECK_TARGETS.filter((target) => stepOf(target) === step);
}

export function refusalsIn(reports: readonly CheckReport[]): Errors {
  const errors: Errors = {};
  for (const { target, results } of reports) {
    const prefix = target === "mail" ? "" : `${target}.`;
    for (const result of results) {
      if (result.kind !== "refused") continue;
      errors[`${prefix}${result.field}`] ??= result.message;
    }
  }
  return errors;
}

export function noticesIn(reports: readonly CheckReport[]): Notices {
  const notices: Notices = {};
  for (const { target, results } of reports) {
    const unreachable = results.find(({ kind }) => kind === "unreachable");
    if (unreachable?.kind === "unreachable") {
      notices[target] = unreachable.message;
    }
  }
  return notices;
}

export function uncheckedIn(reports: readonly CheckReport[]): string[] {
  return reports.flatMap(({ results }) =>
    results.flatMap((result) =>
      result.kind === "unreachable" || result.kind === "not-checked"
        ? [result.message]
        : [],
    ),
  );
}
