import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface FormFieldProps {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  // Right-aligned slot next to the label (e.g. a "what the app listens on"
  // note or a small toggle).
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}

// Label + control + hint, the standard vertical field used across forms.
export function FormField({
  label,
  htmlFor,
  hint,
  action,
  className,
  children,
}: FormFieldProps) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={htmlFor} className="text-[12px] font-semibold">
          {label}
        </Label>
        {action}
      </div>
      {children}
      {hint ? (
        <p className="text-muted-foreground text-[11.5px] leading-snug">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
