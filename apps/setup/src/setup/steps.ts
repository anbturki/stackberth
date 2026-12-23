import type { Placement } from "stackberth/settings";

export const STEPS = [
  "location",
  "account",
  "email",
  "extras",
  "install",
] as const;
export type Step = (typeof STEPS)[number];

export const STEP_TITLE: Record<Step, string> = {
  location: "Location",
  account: "Your account",
  email: "Email",
  extras: "Connections",
  install: "Install",
};

const LOCAL_STEPS: readonly Step[] = ["location", "account", "install"];

export function stepsFor(placement: Placement): readonly Step[] {
  return placement === "local" ? LOCAL_STEPS : STEPS;
}
