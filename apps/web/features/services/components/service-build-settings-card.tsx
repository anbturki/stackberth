"use client";

import {
  type Service,
  type UpdateServiceInput,
  updateServiceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-error";
import { FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { updateService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { useZodForm } from "@/lib/forms/use-zod-form";

export function ServiceBuildSettingsCard({ service }: { service: Service }) {
  const form = useZodForm(updateServiceInputSchema, {
    defaultValues: {
      dockerfilePath: service.dockerfilePath,
      buildContext: service.buildContext,
      port: service.port,
    },
  });

  async function onSubmit(values: UpdateServiceInput) {
    const res = await updateService(service.id, {
      dockerfilePath: values.dockerfilePath,
      buildContext: values.buildContext,
      port: values.port,
    });
    if (res.error) {
      form.setError("root", { message: extractApiError(res.error) });
      return;
    }
    toast.success("Build settings saved. Applies on the next deploy.");
    form.reset(values);
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="card card-pad">
      <div className="mb-2.5 text-[12.5px] font-semibold">Build settings</div>
      <div className="flex flex-col gap-4">
        <FormField
          type="text"
          label="Dockerfile path"
          error={form.formState.errors.dockerfilePath}
          {...form.register("dockerfilePath")}
        />
        <FormField
          type="text"
          label="Build context"
          error={form.formState.errors.buildContext}
          {...form.register("buildContext")}
        />
        <FormField
          type="number"
          label="Port"
          error={form.formState.errors.port}
          {...form.register("port", { valueAsNumber: true })}
        />
      </div>
      <p className="field-hint">Changes apply on the next deploy.</p>
      <FormError
        message={form.formState.errors.root?.message}
        className="mt-3"
      />
      <Button
        type="submit"
        size="sm"
        className="mt-3 h-8"
        disabled={form.formState.isSubmitting || !form.formState.isDirty}
      >
        {form.formState.isSubmitting ? "Saving..." : "Save"}
      </Button>
    </form>
  );
}
