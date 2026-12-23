"use client";

import {
  type createManagedServiceInputSchema,
  NETWORK_SCOPES,
  type ProviderCredential,
} from "@aliturki/stackberth-common/schemas";
import { generateStrongPassword } from "@aliturki/stackberth-common/utils/password";
import { Eye, EyeOff, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Controller, type FieldError } from "react-hook-form";
import { FormField } from "@/components/forms/form-field";
import { FormSelect } from "@/components/forms/form-select";
import { usePlatformName } from "@/components/tenant/tenant-brand-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ZodForm } from "@/lib/forms/use-zod-form";
import { NETWORK_SCOPE_OPTIONS } from "../labels";

type ResourceForm = ZodForm<typeof createManagedServiceInputSchema>;

type PostgresSpecErrors =
  | {
      storageSize?: FieldError;
      databaseName?: FieldError;
      username?: FieldError;
      password?: FieldError;
    }
  | undefined;

type RedisSpecErrors = { storageSize?: FieldError } | undefined;

// Empty text inputs emit "", but these fields are `.optional()` (accept only
// undefined). Coerce blank to undefined so leaving them empty passes.
const emptyToUndefined = (v: string) => (v === "" ? undefined : v);

export function PostgresFields({ form }: { form: ResourceForm }) {
  const specErrors = form.formState.errors.spec as PostgresSpecErrors;
  const [revealPassword, setRevealPassword] = useState(false);
  return (
    <>
      <Controller
        control={form.control}
        name="networkScope"
        render={({ field, fieldState }) => (
          <FormSelect
            label="Network scope"
            required
            error={fieldState.error}
            value={field.value ?? NETWORK_SCOPES.PROJECT}
            onValueChange={field.onChange}
            options={NETWORK_SCOPE_OPTIONS}
          />
        )}
      />
      <FormField
        type="text"
        label="Database name"
        placeholder="Optional. Defaults to identifier with hyphens as underscores."
        error={specErrors?.databaseName}
        {...form.register("spec.databaseName", {
          setValueAs: emptyToUndefined,
        })}
      />
      <FormField
        type="text"
        label="Master username"
        placeholder="Optional. Defaults to database name."
        error={specErrors?.username}
        {...form.register("spec.username", { setValueAs: emptyToUndefined })}
      />
      <Controller
        control={form.control}
        name="spec.password"
        render={({ field, fieldState }) => (
          <div className="space-y-2">
            <Label htmlFor="postgres-password">Master password</Label>
            <div className="flex gap-2">
              <Input
                id="postgres-password"
                type={revealPassword ? "text" : "password"}
                placeholder="Leave blank to auto-generate a 32-char password"
                value={field.value ?? ""}
                onChange={(e) => field.onChange(e.target.value || undefined)}
                className={fieldState.error ? "border-destructive" : ""}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setRevealPassword((v) => !v)}
                aria-label={revealPassword ? "Hide password" : "Show password"}
              >
                {revealPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  field.onChange(generateStrongPassword());
                  setRevealPassword(true);
                }}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Generate
              </Button>
            </div>
            {fieldState.error && (
              <p className="text-sm text-destructive">
                {fieldState.error.message}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Stored securely. Leave blank to auto-generate. You can rotate it
              later from the database's settings.
            </p>
          </div>
        )}
      />
      <Controller
        control={form.control}
        name="spec.instances"
        render={({ field, fieldState }) => (
          <FormSelect
            label="Instances"
            required
            error={fieldState.error}
            value={String(field.value ?? 1)}
            onValueChange={(v) => field.onChange(Number(v))}
            options={[
              { value: "1", label: "1 (single instance)" },
              { value: "3", label: "3 (HA: primary + 2 standbys)" },
            ]}
          />
        )}
      />
      <FormField
        type="text"
        label="Storage size"
        required
        placeholder="10Gi"
        error={specErrors?.storageSize}
        {...form.register("spec.storageSize")}
      />
    </>
  );
}

export function RedisFields({ form }: { form: ResourceForm }) {
  const specErrors = form.formState.errors.spec as RedisSpecErrors;
  return (
    <>
      <FormField
        type="text"
        label="Storage size"
        required
        placeholder="1Gi"
        error={specErrors?.storageSize}
        {...form.register("spec.storageSize")}
      />
      <Controller
        control={form.control}
        name="spec.backupRetention"
        render={({ field, fieldState }) => (
          <FormSelect
            label="Snapshot retention"
            required
            error={fieldState.error}
            value={field.value ?? "7d"}
            onValueChange={(v) => field.onChange(v)}
            options={[
              { value: "7d", label: "7 days" },
              { value: "30d", label: "30 days" },
              { value: "90d", label: "90 days" },
            ]}
          />
        )}
      />
    </>
  );
}

const PLATFORM_DEFAULT = "__platform_default__";

export function ObjectStorageFields({
  form,
  cloudflareCredentials,
}: {
  form: ResourceForm;
  cloudflareCredentials: ProviderCredential[];
}) {
  const platform = usePlatformName();
  const credOptions = [
    {
      value: PLATFORM_DEFAULT,
      label: `Platform default (${platform} managed)`,
    },
    ...cloudflareCredentials.map((c) => ({
      value: c.id,
      label: `${c.label} - ${c.account}`,
    })),
  ];
  return (
    <>
      <Controller
        control={form.control}
        name="spec.cloudflareCredentialId"
        render={({ field, fieldState }) => (
          <FormSelect
            label="Cloudflare account"
            error={fieldState.error}
            value={field.value ?? PLATFORM_DEFAULT}
            onValueChange={(v) =>
              field.onChange(v === PLATFORM_DEFAULT ? undefined : v)
            }
            placeholder="Platform default"
            options={credOptions}
          />
        )}
      />
      <p className="-mt-3 text-xs text-muted-foreground">
        Pick an org-owned Cloudflare credential to put the bucket in your CF
        account. Leave on Platform default to use the shared {platform} R2
        account.
      </p>
    </>
  );
}
