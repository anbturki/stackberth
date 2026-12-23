import { z } from "zod";
import { orgIdSchema } from "../identity";
import { NETWORK_SCOPES, networkScopeSchema } from "../network-scope";
import { envVarKeySchema } from "../service-env-var";
import { objectStoreInputSchema, objectStoreSpecSchema } from "./object-store";
import { postgresSpecSchema } from "./postgres";
import { redisSpecSchema } from "./redis";
import {
  managedServiceKindSchema,
  managedServiceSlugSchema,
  managedServiceStatusSchema,
  passwordRotationStateSchema,
} from "./shared";

export * from "./object-store";
export * from "./postgres";
export * from "./redis";
export * from "./shared";

export const managedServiceSpecSchema = z.discriminatedUnion("kind", [
  postgresSpecSchema,
  redisSpecSchema,
  objectStoreSpecSchema,
]);
export type ManagedServiceSpec = z.infer<typeof managedServiceSpecSchema>;

const managedServiceSpecInputSchema = z.discriminatedUnion("kind", [
  postgresSpecSchema,
  redisSpecSchema,
  objectStoreInputSchema,
]);

export const managedServiceSchema = z.object({
  id: z.string(),
  organizationId: orgIdSchema,
  projectId: z.string(),
  environmentId: z.string(),
  kind: managedServiceKindSchema,
  slug: managedServiceSlugSchema,
  displayName: z.string(),
  spec: managedServiceSpecSchema,
  networkScope: networkScopeSchema,
  status: managedServiceStatusSchema,
  statusMessage: z.string().nullable(),
  envVarKey: z.string().nullable(),
  attachToAllServices: z.boolean(),
  attachServiceIds: z.array(z.string()),
  passwordRotation: passwordRotationStateSchema,
  deletedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type ManagedService = z.infer<typeof managedServiceSchema>;

const attachPolicyRefine = <
  T extends { attachToAllServices?: boolean; attachServiceIds?: string[] },
>(
  v: T,
  ctx: z.RefinementCtx,
): void => {
  if (v.attachToAllServices === true && (v.attachServiceIds?.length ?? 0) > 0) {
    ctx.addIssue({
      code: "custom",
      path: ["attachServiceIds"],
      message:
        "attachServiceIds must be empty when attachToAllServices=true (or set attachToAllServices=false)",
    });
  }
  if (
    v.attachToAllServices === false &&
    (v.attachServiceIds?.length ?? 0) === 0
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["attachServiceIds"],
      message:
        "attachServiceIds must be non-empty when attachToAllServices=false",
    });
  }
};

export const createManagedServiceInputObjectSchema = z.object({
  // Omit to let the server auto-create a fresh 1:1 project from displayName
  // (or the slug). Provide an existing project's id to land the database in
  // that project so it shares a namespace with the apps that consume it.
  projectId: z.string().optional(),
  environmentId: z.string().optional(),
  slug: managedServiceSlugSchema,
  displayName: z.string().min(1).max(80).optional(),
  spec: managedServiceSpecInputSchema,
  networkScope: networkScopeSchema.default(NETWORK_SCOPES.PROJECT),
  // Default applied server-side per kind (postgres -> DATABASE_URL etc.)
  // because the kind isn't visible to a zod default fn for the outer object.
  envVarKey: envVarKeySchema.optional(),
  attachToAllServices: z.boolean().default(true),
  attachServiceIds: z.array(z.string()).default([]),
});

export const createManagedServiceInputSchema =
  createManagedServiceInputObjectSchema.superRefine(attachPolicyRefine);
export type CreateManagedServiceInput = z.infer<
  typeof createManagedServiceInputSchema
>;

export const updateManagedServiceInputObjectSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  envVarKey: envVarKeySchema.optional(),
  attachToAllServices: z.boolean().optional(),
  attachServiceIds: z.array(z.string()).optional(),
  // Flip network reach (postgres). The service reconciles the external
  // LoadBalancer / reach NetworkPolicy to match.
  networkScope: networkScopeSchema.optional(),
});

export const updateManagedServiceInputSchema =
  updateManagedServiceInputObjectSchema.superRefine(attachPolicyRefine);
export type UpdateManagedServiceInput = z.infer<
  typeof updateManagedServiceInputSchema
>;

// GET /api/managed-services?projectId=  (projectId absent = list every
// managed service in the org, powering the top-level Databases view).
export const listManagedServicesQuerySchema = z.object({
  projectId: z.string().optional(),
});
export type ListManagedServicesQuery = z.infer<
  typeof listManagedServicesQuerySchema
>;
