"use client";

import { updateTenantInputSchema } from "@aliturki/stackberth-common/schemas";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-error";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { GetAdminTenant } from "@/lib/api-client";
import { emptyStringAsNull, useZodForm } from "@/lib/forms/use-zod-form";
import { useUpdateAdminTenant } from "../hooks/use-admin-tenants";
import { TenantBrandFields } from "./tenant-brand-fields";
import { normalizeUpdate } from "./tenant-form-normalize";
import { TenantThemeSection } from "./tenant-theme-section";

export function TenantEditForm({
  tenant,
  onDone,
}: {
  tenant: NonNullable<GetAdminTenant>;
  onDone: () => void;
}) {
  const update = useUpdateAdminTenant(tenant.id);
  const form = useZodForm(updateTenantInputSchema, {
    defaultValues: {
      displayName: tenant.displayName,
      logoUrl: tenant.logoUrl,
      primaryColor: tenant.primaryColor,
      secondaryColor: tenant.secondaryColor,
      customDomain: tenant.customDomain,
      subdomain: tenant.subdomain,
      whiteLabel: tenant.whiteLabel,
      allowSelfServeSignup: tenant.allowSelfServeSignup,
    },
  });

  const errors = form.formState.errors;

  return (
    <form
      className="space-y-4"
      onSubmit={form.handleSubmit(async (values) => {
        try {
          await update.mutateAsync(normalizeUpdate(values));
          toast.success("tenant updated");
          onDone();
        } catch (err) {
          form.setError("root", {
            message: err instanceof Error ? err.message : "update failed",
          });
        }
      })}
    >
      <div className="space-y-1">
        <Label>Slug</Label>
        <p className="text-muted-foreground font-mono text-[12px]">
          {tenant.slug}
        </p>
      </div>
      <TenantBrandFields
        displayName={form.register("displayName")}
        displayNameError={errors.displayName}
        logoUrl={form.register("logoUrl", emptyStringAsNull)}
        logoUrlError={errors.logoUrl}
        customDomain={form.register("customDomain", emptyStringAsNull)}
        customDomainError={errors.customDomain}
        subdomain={form.register("subdomain", emptyStringAsNull)}
        subdomainError={errors.subdomain}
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
          disabled={update.isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? "Saving..." : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}
