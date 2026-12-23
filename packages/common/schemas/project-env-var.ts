import { z } from "zod";
import {
  envVarKeySchema,
  envVarValueSchema,
  SERVICE_ENV_VAR_SCOPE,
  serviceEnvVarScopeSchema,
  serviceEnvVarSourceSchema,
} from "./service-env-var";

export const projectEnvVarSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  key: envVarKeySchema,
  value: z.string().nullable(),
  isSecret: z.boolean(),
  scope: serviceEnvVarScopeSchema,
  source: serviceEnvVarSourceSchema,
  updatedAt: z.iso.datetime(),
});
export type ProjectEnvVar = z.infer<typeof projectEnvVarSchema>;

export const listProjectEnvVarsQuerySchema = z.object({
  reveal: z.stringbool().optional().default(false),
});
export type ListProjectEnvVarsQuery = z.infer<
  typeof listProjectEnvVarsQuerySchema
>;

export const upsertProjectEnvVarSchema = z.object({
  key: envVarKeySchema,
  value: envVarValueSchema,
  isSecret: z.boolean().default(true),
  scope: serviceEnvVarScopeSchema.default(SERVICE_ENV_VAR_SCOPE.RUNTIME),
});
export type UpsertProjectEnvVar = z.infer<typeof upsertProjectEnvVarSchema>;

export const putProjectEnvVarsInputSchema = z.object({
  upserts: z.array(upsertProjectEnvVarSchema).default([]),
  deletes: z.array(envVarKeySchema).default([]),
});
export type PutProjectEnvVarsInput = z.infer<
  typeof putProjectEnvVarsInputSchema
>;

export const bulkPasteProjectEnvVarsInputSchema = z.object({
  text: z
    .string()
    .min(1)
    .max(256 * 1024),
  isSecret: z.boolean().default(true),
});
export type BulkPasteProjectEnvVarsInput = z.infer<
  typeof bulkPasteProjectEnvVarsInputSchema
>;

export const bulkPasteEnvVarsResultSchema = z.object({
  added: z.array(envVarKeySchema),
  updated: z.array(envVarKeySchema),
  unchanged: z.array(envVarKeySchema),
});
export type BulkPasteEnvVarsResult = z.infer<
  typeof bulkPasteEnvVarsResultSchema
>;
