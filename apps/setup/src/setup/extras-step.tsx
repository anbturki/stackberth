import {
  type Change,
  INTEGRATIONS,
  type Integration,
} from "stackberth/settings";
import { Button } from "@/components/ui/button";
import { CheckNotice } from "./check-notice";
import type { Draft, Errors, Values } from "./draft";
import { FieldList } from "./field-list";
import { INTEGRATION_OPTIONS } from "./fields";
import type { StepProps } from "./step-props";

const STATUS: Record<Change, string | null> = {
  keep: "Connected",
  off: null,
  set: null,
};

export function ExtrasStep({ draft, errors, notices, onChange }: StepProps) {
  const update = (
    name: Integration,
    entry: Draft["integrations"][Integration],
  ) => onChange({ integrations: { ...draft.integrations, [name]: entry } });

  return (
    <ul className="flex flex-col gap-2">
      {INTEGRATIONS.map((name) => {
        const entry = draft.integrations[name];
        return (
          <ExtraItem
            key={name}
            name={name}
            change={entry.change}
            values={entry.values}
            errors={errors}
            notice={notices[name]}
            onChange={(change) => update(name, { ...entry, change })}
            onValues={(values) => update(name, { ...entry, values })}
          />
        );
      })}
    </ul>
  );
}

type ExtraItemProps = {
  name: Integration;
  change: Change;
  values: Values;
  errors: Errors;
  notice: string | undefined;
  onChange: (change: Change) => void;
  onValues: (values: Values) => void;
};

function ExtraItem({
  name,
  change,
  values,
  errors,
  notice,
  onChange,
  onValues,
}: ExtraItemProps) {
  const { label, description, fields } = INTEGRATION_OPTIONS[name];
  const status = STATUS[change];
  const isEditing = change === "set";
  return (
    <li className="flex flex-col gap-5 bg-muted p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">{label}</h3>
          <p className="text-sm text-muted-foreground">{description}</p>
          {status && <p className="text-sm text-ok">{status}</p>}
        </div>
        <div className="flex gap-2">
          {change !== "off" && (
            <Button
              type="button"
              variant="ghost"
              aria-label={`Remove ${label}`}
              onClick={() => onChange("off")}
            >
              Remove
            </Button>
          )}
          {!isEditing && (
            <Button
              type="button"
              variant="outline"
              aria-label={`${change === "keep" ? "Change" : "Add"} ${label}`}
              onClick={() => onChange("set")}
            >
              {change === "keep" ? "Change" : "Add"}
            </Button>
          )}
        </div>
      </div>
      {isEditing && (
        <FieldList
          fields={fields}
          values={values}
          errors={errors}
          errorPrefix={`${name}.`}
          onChange={onValues}
        />
      )}
      <CheckNotice message={notice} />
    </li>
  );
}
