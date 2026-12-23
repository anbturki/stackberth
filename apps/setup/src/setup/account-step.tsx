import { FieldList } from "./field-list";
import { ACCOUNT_FIELDS } from "./fields";
import type { StepProps } from "./step-props";

export function AccountStep({ draft, errors, onChange }: StepProps) {
  return (
    <FieldList
      fields={ACCOUNT_FIELDS}
      values={draft.account}
      errors={errors}
      onChange={(account) => onChange({ account })}
    />
  );
}
