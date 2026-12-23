"use client";

import { forwardRef, useId } from "react";
import type { FieldError } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface BaseFieldProps {
  label?: string;
  error?: FieldError;
  required?: boolean;
  className?: string;
}

type InputFieldProps = BaseFieldProps &
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
    type: "text" | "email" | "password" | "number" | "tel" | "url";
  };

type TextareaFieldProps = BaseFieldProps &
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
    type: "textarea";
  };

type FormFieldProps = InputFieldProps | TextareaFieldProps;

export const FormField = forwardRef<
  HTMLInputElement | HTMLTextAreaElement,
  FormFieldProps
>(({ label, error, required, className, type, ...props }, ref) => {
  const reactId = useId();
  const fieldId = props.name ?? reactId;

  return (
    <div className={cn("space-y-2", className)}>
      {label && (
        <Label htmlFor={fieldId}>
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}

      {type === "textarea" ? (
        <Textarea
          id={fieldId}
          ref={ref as React.Ref<HTMLTextAreaElement>}
          className={cn(error && "border-destructive")}
          {...(props as React.TextareaHTMLAttributes<HTMLTextAreaElement>)}
        />
      ) : type === "password" ? (
        <PasswordInput
          id={fieldId}
          ref={ref as React.Ref<HTMLInputElement>}
          className={cn(error && "border-destructive")}
          autoComplete="off"
          {...(props as React.InputHTMLAttributes<HTMLInputElement>)}
        />
      ) : (
        <Input
          id={fieldId}
          type={type}
          ref={ref as React.Ref<HTMLInputElement>}
          className={cn(error && "border-destructive")}
          autoComplete="off"
          {...(props as React.InputHTMLAttributes<HTMLInputElement>)}
        />
      )}

      {error && <p className="text-sm text-destructive">{error.message}</p>}
    </div>
  );
});

FormField.displayName = "FormField";
