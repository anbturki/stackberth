import { z } from "zod";
import {
  envVarKeySchema,
  envVarValueSchema,
  SERVICE_ENV_VAR_SCOPE,
  serviceEnvVarScopeSchema,
  serviceEnvVarSourceSchema,
} from "./service-env-var";

export const environmentEnvVarSchema = z.object({
  id: z.string(),
  environmentId: z.string(),
  key: envVarKeySchema,
  value: z.string().nullable(),
  isSecret: z.boolean(),
  scope: serviceEnvVarScopeSchema,
  source: serviceEnvVarSourceSchema,
  updatedAt: z.iso.datetime(),
});
export type EnvironmentEnvVar = z.infer<typeof environmentEnvVarSchema>;

export const listEnvironmentEnvVarsQuerySchema = z.object({
  reveal: z.stringbool().optional().default(false),
});
export type ListEnvironmentEnvVarsQuery = z.infer<
  typeof listEnvironmentEnvVarsQuerySchema
>;

export const upsertEnvironmentEnvVarSchema = z.object({
  key: envVarKeySchema,
  value: envVarValueSchema,
  isSecret: z.boolean().default(true),
  scope: serviceEnvVarScopeSchema.default(SERVICE_ENV_VAR_SCOPE.RUNTIME),
});
export type UpsertEnvironmentEnvVar = z.infer<
  typeof upsertEnvironmentEnvVarSchema
>;

export const putEnvironmentEnvVarsInputSchema = z.object({
  upserts: z.array(upsertEnvironmentEnvVarSchema).default([]),
  deletes: z.array(envVarKeySchema).default([]),
});
export type PutEnvironmentEnvVarsInput = z.infer<
  typeof putEnvironmentEnvVarsInputSchema
>;

export const bulkPasteEnvironmentEnvVarsInputSchema = z.object({
  text: z
    .string()
    .min(1)
    .max(256 * 1024),
  isSecret: z.boolean().default(true),
});
export type BulkPasteEnvironmentEnvVarsInput = z.infer<
  typeof bulkPasteEnvironmentEnvVarsInputSchema
>;
