import type { Notices } from "./checks";
import type { Draft, Errors } from "./draft";

export type StepProps = {
  draft: Draft;
  errors: Errors;
  notices: Notices;
  onChange: (changes: Partial<Draft>) => void;
};
