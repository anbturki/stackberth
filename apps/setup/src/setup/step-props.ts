import type { Draft, Errors } from "./draft";

export type StepProps = {
  draft: Draft;
  errors: Errors;
  onChange: (changes: Partial<Draft>) => void;
};
