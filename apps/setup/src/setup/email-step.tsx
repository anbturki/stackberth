import { MAIL_PROVIDERS } from "stackberth/settings";
import { Button } from "@/components/ui/button";
import { CheckNotice } from "./check-notice";
import { Choice } from "./choice";
import { FieldList } from "./field-list";
import { MAIL_OPTIONS } from "./fields";
import type { StepProps } from "./step-props";

const PROVIDER_OPTIONS = MAIL_PROVIDERS.map((value) => ({
  value,
  label: MAIL_OPTIONS[value].label,
  description: MAIL_OPTIONS[value].description,
}));

export function EmailStep({ draft, errors, notices, onChange }: StepProps) {
  const provider = draft.mailProvider;
  if (draft.mailChange === "keep") {
    return (
      <div className="flex items-center justify-between gap-4 bg-muted p-4">
        <p className="text-sm">
          {MAIL_OPTIONS[provider].label} is set up and stays as it is.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => onChange({ mailChange: "set" })}
        >
          Change
        </Button>
      </div>
    );
  }
  return (
    <>
      <Choice
        label="Email service"
        value={provider}
        options={PROVIDER_OPTIONS}
        onChange={(mailProvider) => onChange({ mailProvider })}
      />
      <FieldList
        key={provider}
        fields={MAIL_OPTIONS[provider].fields}
        values={draft.mail[provider]}
        errors={errors}
        onChange={(values) =>
          onChange({ mail: { ...draft.mail, [provider]: values } })
        }
      />
      <CheckNotice message={notices.mail} />
    </>
  );
}
