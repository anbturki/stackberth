import { useId } from "react";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Choice } from "./choice";
import type { Errors, Values } from "./draft";
import type { FieldSpec } from "./fields";

type FieldListProps = {
  fields: readonly FieldSpec[];
  values: Values;
  errors: Errors;
  errorPrefix?: string;
  onChange: (values: Values) => void;
};

export function FieldList({
  fields,
  values,
  errors,
  errorPrefix = "",
  onChange,
}: FieldListProps) {
  return (
    <FieldGroup>
      {fields.map((field) => (
        <OneField
          key={field.name}
          field={field}
          value={values[field.name] ?? ""}
          error={errors[`${errorPrefix}${field.name}`]}
          onChange={(value) => onChange({ ...values, [field.name]: value })}
        />
      ))}
    </FieldGroup>
  );
}

type FieldProps = {
  field: FieldSpec;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
};

function OneField(props: FieldProps) {
  const { field, value, error, onChange } = props;
  if (!field.options) return <TextField {...props} />;
  return (
    <FieldSet>
      <FieldLegend variant="label">{field.label}</FieldLegend>
      <Choice
        label={field.label}
        value={value}
        options={field.options}
        onChange={onChange}
      />
      {error && <FieldError>{error}</FieldError>}
    </FieldSet>
  );
}

export function TextField({ field, value, error, onChange }: FieldProps) {
  const id = useId();
  const messageId = `${id}-message`;
  const shared = {
    id,
    name: field.name,
    value,
    placeholder: field.placeholder && `Example: ${field.placeholder}`,
    autoComplete: "off",
    spellCheck: false,
    "aria-invalid": Boolean(error),
    "aria-describedby": messageId,
  };
  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
      {field.kind === "multiline" ? (
        <Textarea
          {...shared}
          rows={5}
          className="font-mono text-xs"
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input
          {...shared}
          type={field.kind === "secret" ? "password" : "text"}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <div id={messageId}>
        {error ? (
          <FieldError>{error}</FieldError>
        ) : (
          field.hint && <FieldDescription>{field.hint}</FieldDescription>
        )}
      </div>
    </Field>
  );
}
