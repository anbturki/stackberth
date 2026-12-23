"use client";

import {
  type ManagedService,
  type UpdateManagedServiceInput,
  updateManagedServiceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateManagedService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { useZodForm } from "@/lib/forms/use-zod-form";
import { RESOURCE_KIND_META } from "@/lib/resource-kinds";

export function InjectionEditorCard({
  resource,
  onSaved,
}: {
  resource: ManagedService;
  onSaved?: (next: ManagedService) => void;
}) {
  const meta = RESOURCE_KIND_META[resource.kind];
  const [saving, setSaving] = useState(false);
  const form = useZodForm(updateManagedServiceInputSchema, {
    defaultValues: {
      attachToAllServices: resource.attachToAllServices,
      envVarKey: resource.envVarKey ?? undefined,
    },
  });

  const attach = form.watch("attachToAllServices") ?? false;
  const currentKey = form.watch("envVarKey");
  const previewKeys = meta.injectedKeys(currentKey?.trim() || null);

  async function onSubmit(values: UpdateManagedServiceInput) {
    setSaving(true);
    try {
      const res = await updateManagedService(resource.id, {
        attachToAllServices: values.attachToAllServices,
        envVarKey:
          values.attachToAllServices && values.envVarKey
            ? values.envVarKey
            : undefined,
      });
      if (res.error) {
        form.setError("root", { message: extractApiError(res.error) });
        return;
      }
      toast.success("Injection policy updated");
      if (res.data && onSaved) onSaved(res.data as ManagedService);
      form.reset({
        attachToAllServices: values.attachToAllServices,
        envVarKey: values.envVarKey ?? undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Auto-injection</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
        >
          <Controller
            control={form.control}
            name="attachToAllServices"
            render={({ field }) => (
              <div className="flex items-start gap-3">
                <Checkbox
                  id="inject-edit"
                  checked={field.value ?? false}
                  onCheckedChange={(v) => field.onChange(v === true)}
                  className="mt-0.5"
                />
                <div className="flex-1 space-y-1">
                  <Label htmlFor="inject-edit" className="cursor-pointer">
                    Inject connection details into services
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    When on, the env var{previewKeys.length > 1 ? "s" : ""}{" "}
                    below are kept in sync on every service in this project.
                    Toggling off removes them on the next reconcile.
                  </p>
                </div>
              </div>
            )}
          />

          {attach && (
            <div className="pl-7">
              <Label
                htmlFor="env-var-key-edit"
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
                      id="env-var-key-edit"
                      className={`mt-1 font-mono ${fieldState.error ? "border-destructive" : ""}`}
                      placeholder={meta.envVarKeyDefault}
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value || undefined)
                      }
                    />
                    {fieldState.error && (
                      <p className="mt-1 text-sm text-destructive">
                        {fieldState.error.message}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      Will inject:{" "}
                      <span className="font-mono">
                        {previewKeys.join(", ")}
                      </span>
                    </p>
                  </>
                )}
              />
            </div>
          )}

          <FormError message={form.formState.errors.root?.message} />

          <Button
            type="submit"
            className="self-start"
            disabled={saving || !form.formState.isDirty}
          >
            {saving ? "Saving..." : "Save"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
