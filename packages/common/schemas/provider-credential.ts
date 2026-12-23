import { z } from "zod";
import { orgIdSchema, providerIdSchema } from "./identity";

export const PROVIDER_KIND = {
  GITHUB: "github",
} as const;
export const providerKindSchema = z.enum([PROVIDER_KIND.GITHUB]);
export type ProviderKind = z.infer<typeof providerKindSchema>;

export const CREDENTIAL_AUTH_METHOD = {
  OAUTH: "oauth", // OAuth (refresh + access tokens). Today: github-user only.
  API_KEY: "api-key", // Single static token.
  GITHUB_APP_INSTALLATION: "github-app-installation",
} as const;
export const credentialAuthMethodSchema = z.enum([
  CREDENTIAL_AUTH_METHOD.OAUTH,
  CREDENTIAL_AUTH_METHOD.API_KEY,
  CREDENTIAL_AUTH_METHOD.GITHUB_APP_INSTALLATION,
]);
export type CredentialAuthMethod = z.infer<typeof credentialAuthMethodSchema>;

// The decrypted credential payload. Discriminated by `kind`. Stored on disk
// only as AES-256-GCM ciphertext in provider_credentials.payload_encrypted_b64;
// only the adapter that needs it should decrypt and use it.
export const credentialPayloadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("oauth"),
    accessToken: z.string(),
    refreshToken: z.string().optional(),
    expiresAt: z.string().optional(),
    scope: z.string().optional(),
  }),
  z.object({
    kind: z.literal("api-key"),
    token: z.string(),
  }),
  z.object({
    kind: z.literal("github-app-installation"),
    installationId: z.number().int().positive(),
    accountLogin: z.string(),
    accountType: z.enum(["User", "Organization"]),
    accountId: z.number().int().positive(),
    repoSelection: z.enum(["all", "selected"]),
  }),
]);
export type CredentialPayload = z.infer<typeof credentialPayloadSchema>;

export const CREDENTIAL_STATUS = {
  OK: "ok",
  EXPIRED: "expired",
  INVALID: "invalid",
  UNVERIFIED: "unverified",
  REVOKED: "revoked",
} as const;
export const credentialStatusSchema = z.enum(
  Object.values(CREDENTIAL_STATUS) as [string, ...string[]],
);
export type CredentialStatus =
  (typeof CREDENTIAL_STATUS)[keyof typeof CREDENTIAL_STATUS];

// Public shape: the row as returned over the api (no encrypted payload).
// Dates are wire-format ISO strings (z.iso.datetime), not z.coerce.date(),
// because zod 4's toJSONSchema rejects Date types ("Date cannot be
// represented in JSON Schema"). Routes serialize Drizzle Date columns to
// ISO strings at the boundary (apps/api/src/lib/serialize.ts).
export const providerCredentialSchema = z.object({
  id: providerIdSchema,
  orgId: orgIdSchema,
  kind: providerKindSchema,
  label: z.string(),
  account: z.string(),
  authMethod: credentialAuthMethodSchema,
  status: credentialStatusSchema,
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export type ProviderCredential = z.infer<typeof providerCredentialSchema>;

// POST /api/credentials body.
export const createCredentialSchema = z.object({
  kind: providerKindSchema,
  label: z.string().min(1),
  account: z.string().min(1),
  authMethod: credentialAuthMethodSchema,
  payload: credentialPayloadSchema,
});
export type CreateCredentialInput = z.infer<typeof createCredentialSchema>;
