import { useId } from "react";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
        <TextField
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

type TextFieldProps = {
  field: FieldSpec;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
};

export function TextField({ field, value, error, onChange }: TextFieldProps) {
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
