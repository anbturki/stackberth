"use client";

import type {
  Control,
  FieldError,
  FieldPath,
  FieldValues,
} from "react-hook-form";
import { Controller } from "react-hook-form";
import { Separator } from "@/components/ui/separator";
import { ColorField } from "./color-field";

export function TenantThemeSection<T extends FieldValues>({
  control,
  primaryError,
  secondaryError,
}: {
  control: Control<T>;
  primaryError?: FieldError;
  secondaryError?: FieldError;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
          Theme
        </span>
        <Separator className="flex-1" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Controller
          control={control}
          name={"primaryColor" as FieldPath<T>}
          render={({ field }) => (
            <ColorField
              id="primaryColor"
              label="Primary"
              description="Buttons, links, accents."
              value={(field.value ?? null) as string | null}
              onChange={(next) => field.onChange(next)}
              error={primaryError}
            />
          )}
        />
        <Controller
          control={control}
          name={"secondaryColor" as FieldPath<T>}
          render={({ field }) => (
            <ColorField
              id="secondaryColor"
              label="Secondary"
              description="Highlights and secondary accents."
              value={(field.value ?? null) as string | null}
              onChange={(next) => field.onChange(next)}
              error={secondaryError}
            />
          )}
        />
      </div>
    </div>
  );
}
