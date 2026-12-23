"use client";

import { createHostClusterInputSchema } from "@aliturki/stackberth-common/schemas";
import { Controller, type FieldError } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-error";
import { FormField } from "@/components/forms/form-field";
import { FormSelect } from "@/components/forms/form-select";
import { Button } from "@/components/ui/button";
import { useAdminTenants } from "@/features/admin-tenants";
import { useZodForm } from "@/lib/forms/use-zod-form";
import { useCreateAdminHostCluster } from "../hooks/use-admin-host-clusters";
import { REACH_MODE_OPTIONS, splitIps } from "../lib/reach";

export function HostClusterCreateForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (host: { id: string; slug: string }) => void;
}) {
  const tenants = useAdminTenants();
  const create = useCreateAdminHostCluster();

  const form = useZodForm(createHostClusterInputSchema, {
    defaultValues: {
      tenantId: "",
      displayName: "",
      region: "us-east-1",
      provider: "aws",
      reachMode: "public-ip",
      ingressPublicIps: [],
    },
  });
  const errors = form.formState.errors;

  const tenantOptions = tenants.data ?? [];
  const submitDisabled = create.isPending || tenants.isLoading;

  return (
    <form
      className="space-y-4"
      onSubmit={form.handleSubmit(async (values) => {
        try {
          const res = await create.mutateAsync(values);
          toast.success("host cluster created");
          onCreated({ id: res.id, slug: res.slug });
        } catch (err) {
          form.setError("root", {
            message: err instanceof Error ? err.message : "create failed",
          });
        }
      })}
    >
      <div className="space-y-4">
        <Controller
          control={form.control}
          name="tenantId"
          render={({ field }) => (
            <FormSelect
              label="Tenant"
              required
              name="tenantId"
              value={field.value}
              onValueChange={field.onChange}
              placeholder={
                tenants.isLoading ? "Loading tenants..." : "Choose a tenant"
              }
              options={tenantOptions.map((t) => ({
                value: t.id,
                label: t.displayName,
              }))}
              error={errors.tenantId}
            />
          )}
        />
        {tenants.error && (
          <p className="text-destructive text-sm">
            failed to load tenants - reload the page
          </p>
        )}
        <FormField
          type="text"
          label="Display name"
          required
          placeholder="Stackberth"
          {...form.register("displayName")}
          error={errors.displayName}
        />
        <div className="grid grid-cols-2 gap-4">
          <FormField
            type="text"
            label="Provider"
            placeholder="aws"
            {...form.register("provider")}
            error={errors.provider}
          />
          <FormField
            type="text"
            label="Region"
            placeholder="us-east-1"
            {...form.register("region")}
            error={errors.region}
          />
        </div>
        <Controller
          control={form.control}
          name="reachMode"
          render={({ field }) => (
            <FormSelect
              label="Reach mode"
              name="reachMode"
              value={field.value}
              onValueChange={field.onChange}
              options={REACH_MODE_OPTIONS}
              error={errors.reachMode}
            />
          )}
        />
        <Controller
          control={form.control}
          name="ingressPublicIps"
          render={({ field }) => (
            <FormField
              type="text"
              label="Ingress public IP(s)"
              placeholder="203.0.113.10, 203.0.113.11"
              value={(field.value ?? []).join(", ")}
              onChange={(e) => field.onChange(splitIps(e.target.value))}
              error={errors.ingressPublicIps as FieldError | undefined}
            />
          )}
        />
      </div>
      <FormError message={form.formState.errors.root?.message} />
      <div className="flex items-center justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={create.isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={submitDisabled}>
          {create.isPending ? "Creating..." : "Create host"}
        </Button>
      </div>
    </form>
  );
}
