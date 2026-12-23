"use client";

import { forwardRef, useId } from "react";
import type { FieldError } from "react-hook-form";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface SelectOption {
  value: string;
  label: string;
}

interface FormSelectProps {
  label?: string;
  error?: FieldError;
  required?: boolean;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  onValueChange?: (value: string) => void;
  value?: string;
  name?: string;
}

export const FormSelect = forwardRef<HTMLButtonElement, FormSelectProps>(
  (
    {
      label,
      error,
      required,
      options,
      placeholder,
      className,
      onValueChange,
      value,
      name,
    },
    ref,
  ) => {
    const reactId = useId();
    const fieldId = name ?? reactId;

    return (
      <div className={cn("space-y-2", className)}>
        {label && (
          <Label htmlFor={fieldId}>
            {label}
            {required && <span className="text-destructive ml-1">*</span>}
          </Label>
        )}

        <Select onValueChange={onValueChange} value={value}>
          <SelectTrigger
            ref={ref}
            id={fieldId}
            className={cn("w-full", error && "border-destructive")}
          >
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {error && <p className="text-sm text-destructive">{error.message}</p>}
      </div>
    );
  },
);

FormSelect.displayName = "FormSelect";
