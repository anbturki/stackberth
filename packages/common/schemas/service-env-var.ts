import { z } from "zod";

// Where a var is materialised.
//   runtime - injected into the deployed pod via tenant-secrets-reconciler.
//   build   - injected as --build-arg into the BuildKit Job.
//   both    - both paths (e.g. NEXT_PUBLIC_* vars baked at build AND
//             available at SSR runtime).
export const SERVICE_ENV_VAR_SCOPE = {
  RUNTIME: "runtime",
  BUILD: "build",
  BOTH: "both",
} as const;
export const serviceEnvVarScopeSchema = z.enum([
  SERVICE_ENV_VAR_SCOPE.RUNTIME,
  SERVICE_ENV_VAR_SCOPE.BUILD,
  SERVICE_ENV_VAR_SCOPE.BOTH,
]);
export type ServiceEnvVarScope = z.infer<typeof serviceEnvVarScopeSchema>;

// Origin of a var. Drives the UI lock (user-editable vs read-only) and
// guards the env-var service from overwriting machine-managed rows.
//   user    - human-entered via UI / API.
//   managed - injected by a managed-resource binding (Postgres/Valkey/...)
//             or a template instance.
export const SERVICE_ENV_VAR_SOURCE = {
  USER: "user",
  MANAGED: "managed",
} as const;
export const serviceEnvVarSourceSchema = z.enum([
  SERVICE_ENV_VAR_SOURCE.USER,
  SERVICE_ENV_VAR_SOURCE.MANAGED,
]);
export type ServiceEnvVarSource = z.infer<typeof serviceEnvVarSourceSchema>;

// Conservative env-var key rules: POSIX-ish identifier, capital-by-
// convention but we don't force it. The platform layer rejects a few
// specific keys (PATH, HOME, LD_PRELOAD) that would alter the runtime.
export const envVarKeySchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, {
    message:
      "env var key must start with a letter or underscore and contain only alphanumerics + underscores",
  });

// Per [Kubernetes Secret docs](https://kubernetes.io/docs/concepts/configuration/secret/#restriction-data-size)
// a Secret caps at 1 MiB total. We cap per-value at 16 KiB and the
// per-(service, environment) sum at 256 KiB to stay well under both
// BuildKit and K8s limits.
export const ENV_VAR_VALUE_MAX_BYTES = 16 * 1024;
export const ENV_VAR_TOTAL_MAX_BYTES_PER_ENV = 256 * 1024;

export const envVarValueSchema = z.string().max(ENV_VAR_VALUE_MAX_BYTES, {
  message: `value exceeds ${ENV_VAR_VALUE_MAX_BYTES} byte cap`,
});

// Wire shape returned by GET. value is null unless the request supplied
// `?reveal=true` AND the row is_secret=false OR the caller has reveal
// permission (today: any org member).
export const serviceEnvVarSchema = z.object({
  id: z.string(),
  serviceId: z.string(),
  environmentId: z.string(),
  key: envVarKeySchema,
  value: z.string().nullable(),
  isSecret: z.boolean(),
  scope: serviceEnvVarScopeSchema,
  source: serviceEnvVarSourceSchema,
  updatedAt: z.iso.datetime(),
});
export type ServiceEnvVar = z.infer<typeof serviceEnvVarSchema>;

// Optional env target. Absent => the service's project's production env
// (the v1 default). Present => the caller is the env-switcher UI picking
// a non-prod env; the service layer verifies it belongs to the same
// project before reading/writing.
export const listServiceEnvVarsQuerySchema = z.object({
  reveal: z.stringbool().optional().default(false),
  environmentId: z.string().optional(),
});
export type ListServiceEnvVarsQuery = z.infer<
  typeof listServiceEnvVarsQuerySchema
>;

export const upsertServiceEnvVarSchema = z.object({
  key: envVarKeySchema,
  value: envVarValueSchema,
  isSecret: z.boolean().default(true),
  scope: serviceEnvVarScopeSchema.default(SERVICE_ENV_VAR_SCOPE.RUNTIME),
});
export type UpsertServiceEnvVar = z.infer<typeof upsertServiceEnvVarSchema>;

export const putServiceEnvVarsInputSchema = z.object({
  upserts: z.array(upsertServiceEnvVarSchema).default([]),
  deletes: z.array(envVarKeySchema).default([]),
  environmentId: z.string().optional(),
});
export type PutServiceEnvVarsInput = z.infer<
  typeof putServiceEnvVarsInputSchema
>;

// POST /bulk-paste body. Server returns a parsed diff plus applies it in
// the same call (no two-step confirm: the client previews via a local
// parse + the diff field on the response, then can reapply with a
// regular PUT if the user edits).
export const bulkPasteServiceEnvVarsInputSchema = z.object({
  text: z.string().min(1).max(ENV_VAR_TOTAL_MAX_BYTES_PER_ENV),
  isSecret: z.boolean().default(true),
  scope: serviceEnvVarScopeSchema.default(SERVICE_ENV_VAR_SCOPE.RUNTIME),
  environmentId: z.string().optional(),
});
export type BulkPasteServiceEnvVarsInput = z.infer<
  typeof bulkPasteServiceEnvVarsInputSchema
>;

export const bulkPasteServiceEnvVarsResultSchema = z.object({
  added: z.array(envVarKeySchema),
  updated: z.array(envVarKeySchema),
  unchanged: z.array(envVarKeySchema),
});
export type BulkPasteServiceEnvVarsResult = z.infer<
  typeof bulkPasteServiceEnvVarsResultSchema
>;
