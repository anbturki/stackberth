"use client";

import {
  type CreateServiceInput,
  createServiceInputSchema,
  DEPLOY_TRIGGER,
  NETWORK_SCOPES,
  SERVICE_BUILDER,
  SERVICE_KIND,
} from "@aliturki/stackberth-common/schemas";
import { useRouter } from "next/navigation";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-error";
import { FormField } from "@/components/forms/form-field";
import { FormSelect } from "@/components/forms/form-select";
import { Button } from "@/components/ui/button";
import { createService, deployService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { useZodForm } from "@/lib/forms/use-zod-form";
import { NETWORK_SCOPE_OPTIONS } from "../labels";

export function CreateImageServiceForm({
  projectId,
  projectSlug,
}: {
  projectId: string;
  projectSlug: string;
}) {
  const router = useRouter();

  const form = useZodForm(createServiceInputSchema, {
    defaultValues: {
      projectId,
      displayName: "",
      kind: SERVICE_KIND.WEB,
      repoFullName: null,
      installationId: null,
      defaultBranch: "main",
      builder: SERVICE_BUILDER.IMAGE,
      dockerfilePath: "Dockerfile",
      buildContext: ".",
      imageRef: "",
      port: 3000,
      networkScope: NETWORK_SCOPES.PUBLIC,
    },
  });

  async function onSubmit(values: CreateServiceInput) {
    const res = await createService(values);
    if (res.error) {
      form.setError("root", { message: extractApiError(res.error) });
      return;
    }
    toast.success("service created");
    if (res.data && "id" in res.data && "slug" in res.data) {
      const newId = res.data.id;
      const serviceHref = `/${projectSlug}?service=${res.data.slug as string}`;
      // First deploy: no build step, just synthesize manifests with imageRef.
      const deployRes = await deployService(newId, {
        triggeredBy: DEPLOY_TRIGGER.MANUAL,
      });
      if (deployRes.error) {
        toast.error(`Auto-deploy failed: ${extractApiError(deployRes.error)}`);
        router.push(serviceHref);
        return;
      }
      toast.success("Deploy queued");
      router.push(serviceHref);
    }
  }

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      className="flex flex-col gap-5"
    >
      <FormField
        type="text"
        label="Image reference"
        placeholder="ghcr.io/owner/repo:tag"
        required
        error={form.formState.errors.imageRef}
        {...form.register("imageRef")}
      />
      <p className="text-muted-foreground -mt-3 text-[12px]">
        A pullable OCI image. Public registries work out of the box; private
        registries need an image-registry credential (coming soon).
      </p>

      <FormField
        type="text"
        label="Display name"
        required
        placeholder="API service"
        error={form.formState.errors.displayName}
        {...form.register("displayName")}
      />
      <FormField
        type="number"
        label="Port"
        required
        error={form.formState.errors.port}
        {...form.register("port", { valueAsNumber: true })}
      />

      <div className="flex flex-col gap-2">
        <Controller
          control={form.control}
          name="networkScope"
          render={({ field, fieldState }) => (
            <FormSelect
              label="Network scope"
              required
              error={fieldState.error}
              value={field.value}
              onValueChange={(v) => field.onChange(v)}
              options={NETWORK_SCOPE_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
              }))}
            />
          )}
        />
        <p className="text-muted-foreground text-xs">
          Public services get a hostname on your app domain. Project and
          workspace scopes are not exposed publicly.
        </p>
      </div>

      <FormError message={form.formState.errors.root?.message} />

      <Button
        type="submit"
        disabled={form.formState.isSubmitting}
        className="self-start"
      >
        {form.formState.isSubmitting ? "Creating..." : "Create + deploy"}
      </Button>
    </form>
  );
}
