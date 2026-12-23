"use client";

import { createTenantInputSchema } from "@aliturki/stackberth-common/schemas";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-error";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { emptyStringAsNull, useZodForm } from "@/lib/forms/use-zod-form";
import { useCreateAdminTenant } from "../hooks/use-admin-tenants";
import { TenantBrandFields } from "./tenant-brand-fields";
import { normalizeCreate } from "./tenant-form-normalize";
import { TenantThemeSection } from "./tenant-theme-section";

export function TenantCreateForm({ onDone }: { onDone: () => void }) {
  const create = useCreateAdminTenant();
  const form = useZodForm(createTenantInputSchema, {
    defaultValues: {
      displayName: "",
      logoUrl: null,
      primaryColor: null,
      secondaryColor: null,
      subdomain: null,
      whiteLabel: false,
      allowSelfServeSignup: false,
    },
  });

  const errors = form.formState.errors;

  return (
    <form
      className="space-y-4"
      onSubmit={form.handleSubmit(async (values) => {
        try {
          await create.mutateAsync(normalizeCreate(values));
          toast.success("tenant created");
          onDone();
        } catch (err) {
          form.setError("root", {
            message: err instanceof Error ? err.message : "create failed",
          });
        }
      })}
    >
      <TenantBrandFields
        displayName={form.register("displayName")}
        displayNameError={errors.displayName}
        displayNameRequired
        logoUrl={form.register("logoUrl", emptyStringAsNull)}
        logoUrlError={errors.logoUrl}
        subdomain={form.register("subdomain", emptyStringAsNull)}
        subdomainError={errors.subdomain}
        subdomainHelp="Leave blank to default to the display-name slug. Edit later anytime."
        whiteLabelController={
          <Controller
            control={form.control}
            name="whiteLabel"
            render={({ field }) => (
              <Switch
                checked={field.value ?? false}
                onCheckedChange={field.onChange}
              />
            )}
          />
        }
        selfServeSignupController={
          <Controller
            control={form.control}
            name="allowSelfServeSignup"
            render={({ field }) => (
              <Switch
                checked={field.value ?? false}
                onCheckedChange={field.onChange}
              />
            )}
          />
        }
      />
      <TenantThemeSection
        control={form.control}
        primaryError={errors.primaryColor}
        secondaryError={errors.secondaryColor}
      />
      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onDone}
          disabled={create.isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? "Creating..." : "Create tenant"}
        </Button>
      </DialogFooter>
    </form>
  );
}
