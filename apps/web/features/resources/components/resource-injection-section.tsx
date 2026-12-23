"use client";

import type {
  createManagedServiceInputSchema,
  ManagedServiceKind,
} from "@aliturki/stackberth-common/schemas";
import { Controller } from "react-hook-form";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ZodForm } from "@/lib/forms/use-zod-form";
import { RESOURCE_KIND_META } from "@/lib/resource-kinds";

type ResourceForm = ZodForm<typeof createManagedServiceInputSchema>;

export function ResourceInjectionSection({
  form,
  kind,
}: {
  form: ResourceForm;
  kind: ManagedServiceKind;
}) {
  const meta = RESOURCE_KIND_META[kind];
  return (
    <div className="space-y-3 rounded-md border bg-muted/30 p-3">
      <Controller
        control={form.control}
        name="attachToAllServices"
        render={({ field }) => (
          <div className="flex items-start gap-3">
            <Checkbox
              id="auto-inject"
              checked={field.value}
              onCheckedChange={(v) => field.onChange(v === true)}
              className="mt-0.5"
            />
            <div className="flex-1 space-y-1">
              <Label htmlFor="auto-inject" className="cursor-pointer">
                Auto-inject connection details into services
              </Label>
              <p className="text-xs text-muted-foreground">
                Adds {meta.injectedKeys(null).join(", ")} as env vars on every
                service in this project once the resource is healthy. Toggle off
                if you'd rather wire it up manually.
              </p>
            </div>
          </div>
        )}
      />
      {form.watch("attachToAllServices") && (
        <div className="pl-7">
          <Label
            htmlFor="env-var-key"
            className="text-xs uppercase tracking-wide text-muted-foreground"
          >
            {meta.envVarKeyLabel}
          </Label>
          <Controller
            control={form.control}
            name="envVarKey"
            render={({ field, fieldState }) => (
              <>
                <Input
                  id="env-var-key"
                  className={`mt-1 font-mono ${fieldState.error ? "border-destructive" : ""}`}
                  placeholder={meta.envVarKeyDefault}
                  value={field.value ?? ""}
                  onChange={(e) => field.onChange(e.target.value || undefined)}
                />
                {fieldState.error && (
                  <p className="mt-1 text-sm text-destructive">
                    {fieldState.error.message}
                  </p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  Will inject:{" "}
                  <span className="font-mono">
                    {meta.injectedKeys(field.value?.trim() || null).join(", ")}
                  </span>
                </p>
              </>
            )}
          />
        </div>
      )}
    </div>
  );
}
