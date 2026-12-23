import { useId } from "react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

type Option<T extends string> = {
  value: T;
  label: string;
  description: string;
};

type ChoiceProps<T extends string> = {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
};

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: ChoiceProps<T>) {
  const id = useId();
  const select = (next: string) => {
    const option = options.find((candidate) => candidate.value === next);
    if (option) onChange(option.value);
  };
  return (
    <RadioGroup aria-label={label} value={value} onValueChange={select}>
      {options.map((option) => (
        <label
          key={option.value}
          htmlFor={`${id}-${option.value}`}
          className="flex cursor-pointer items-start gap-3 bg-muted p-4 transition-colors hover:bg-accent has-data-checked:bg-primary/10"
        >
          <RadioGroupItem
            id={`${id}-${option.value}`}
            value={option.value}
            className="mt-0.5"
          />
          <span className="flex flex-col gap-1">
            <span className="text-sm font-medium">{option.label}</span>
            <span className="text-sm text-muted-foreground">
              {option.description}
            </span>
          </span>
        </label>
      ))}
    </RadioGroup>
  );
}
