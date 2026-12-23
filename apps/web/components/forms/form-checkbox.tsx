"use client";

import { forwardRef, useId } from "react";
import type { FieldError } from "react-hook-form";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface FormCheckboxProps {
  label: string;
  error?: FieldError;
  className?: string;
  onCheckedChange?: (checked: boolean) => void;
  checked?: boolean;
  name?: string;
}

export const FormCheckbox = forwardRef<HTMLButtonElement, FormCheckboxProps>(
  ({ label, error, className, onCheckedChange, checked, name }, ref) => {
    const reactId = useId();
    const fieldId = name ?? reactId;

    return (
      <div className={cn("space-y-2", className)}>
        <div className="flex items-center space-x-2">
          <Checkbox
            ref={ref}
            id={fieldId}
            checked={checked}
            onCheckedChange={onCheckedChange}
          />
          <Label
            htmlFor={fieldId}
            className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
          >
            {label}
          </Label>
        </div>

        {error && <p className="text-sm text-destructive">{error.message}</p>}
      </div>
    );
  },
);

FormCheckbox.displayName = "FormCheckbox";
