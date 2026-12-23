"use client";

import type { FieldError, UseFormRegisterReturn } from "react-hook-form";
import { FormField } from "@/components/forms/form-field";
import { Label } from "@/components/ui/label";

export function TenantBrandFields({
  displayName,
  displayNameError,
  displayNameRequired = false,
  logoUrl,
  logoUrlError,
  customDomain,
  customDomainError,
  subdomain,
  subdomainError,
  subdomainHelp,
  whiteLabelController,
  selfServeSignupController,
}: {
  displayName: UseFormRegisterReturn;
  displayNameError: FieldError | undefined;
  displayNameRequired?: boolean;
  logoUrl: UseFormRegisterReturn;
  logoUrlError: FieldError | undefined;
  customDomain?: UseFormRegisterReturn;
  customDomainError?: FieldError | undefined;
  subdomain?: UseFormRegisterReturn;
  subdomainError?: FieldError | undefined;
  subdomainHelp?: string;
  whiteLabelController: React.ReactNode;
  selfServeSignupController: React.ReactNode;
}) {
  return (
    <>
      <FormField
        type="text"
        label="Display name"
        required={displayNameRequired}
        placeholder="CustomerCo"
        {...displayName}
        error={displayNameError}
      />
      {subdomain ? (
        <div className="space-y-1">
          <FormField
            type="text"
            label="Subdomain"
            placeholder="acme"
            {...subdomain}
            error={subdomainError}
          />
          <p className="text-muted-foreground text-[11.5px]">
            {subdomainHelp ??
              "Forms the tenant URL on your platform domain. Editable later."}
          </p>
        </div>
      ) : null}
      <FormField
        type="url"
        label="Logo URL"
        placeholder="https://customerco.com/logo.svg"
        {...logoUrl}
        error={logoUrlError}
      />
      {customDomain ? (
        <FormField
          type="text"
          label="Custom domain"
          placeholder="app.customerco.com"
          {...customDomain}
          error={customDomainError}
        />
      ) : null}
      <div className="flex items-center justify-between rounded-md border px-3 py-2">
        <div>
          <Label className="text-[13px] font-medium">White-label</Label>
          <p className="text-muted-foreground mt-0.5 text-[11.5px]">
            Hide "powered by Stackberth" surfaces; use the tenant's own domain
            for emails.
          </p>
        </div>
        {whiteLabelController}
      </div>
      <div className="flex items-center justify-between rounded-md border px-3 py-2">
        <div>
          <Label className="text-[13px] font-medium">Self-serve signup</Label>
          <p className="text-muted-foreground mt-0.5 text-[11.5px]">
            Let anyone who signs in on this tenant get their own workspace. Off
            keeps it invite-only.
          </p>
        </div>
        {selfServeSignupController}
      </div>
    </>
  );
}
