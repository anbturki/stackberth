import type {
  CreateTenantInput,
  UpdateTenantInput,
} from "@aliturki/stackberth-common/schemas";

function emptyToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function passOrTrim(
  value: string | null | undefined,
): string | null | undefined {
  return value === undefined ? undefined : emptyToNull(value);
}

// Explicit field-by-field shape: a new schema field that needs cleanup must
// be added here, and an unintentional pass-through shows up in the diff.
export function normalizeCreate(values: CreateTenantInput): CreateTenantInput {
  return {
    displayName: values.displayName,
    logoUrl: emptyToNull(values.logoUrl ?? null),
    primaryColor: emptyToNull(values.primaryColor ?? null),
    secondaryColor: emptyToNull(values.secondaryColor ?? null),
    subdomain: emptyToNull(values.subdomain ?? null),
    whiteLabel: values.whiteLabel ?? false,
    allowSelfServeSignup: values.allowSelfServeSignup ?? false,
  };
}

export function normalizeUpdate(values: UpdateTenantInput): UpdateTenantInput {
  return {
    displayName: values.displayName,
    logoUrl: passOrTrim(values.logoUrl),
    primaryColor: passOrTrim(values.primaryColor),
    secondaryColor: passOrTrim(values.secondaryColor),
    customDomain: passOrTrim(values.customDomain),
    subdomain: passOrTrim(values.subdomain),
    whiteLabel: values.whiteLabel,
    allowSelfServeSignup: values.allowSelfServeSignup,
  };
}
