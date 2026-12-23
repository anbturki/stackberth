import { z } from "zod";
import { SLEEP_SCHEDULES } from "../constants";

// Environment slug. Same K8s-name shape as project + cluster; used as the
// vCluster namespace name for non-prod envs. prod's
// slug is the literal "production" but lives in the "default" ns to avoid
// migration churn.
export const environmentSlugSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/, {
    message: "lowercase letters, digits, and dashes; no leading/trailing dash",
  });

export const PRODUCTION_ENV_SLUG = "production" as const;

export const environmentSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  slug: environmentSlugSchema,
  displayName: z.string().min(1),
  isProduction: z.boolean(),
  sleepSchedule: z.enum(SLEEP_SCHEDULES),
  createdAt: z.iso.datetime(),
});
export type Environment = z.infer<typeof environmentSchema>;

// CRUD inputs. isProduction is intentionally not settable - it's flipped
// on by the auto-create at project create time and never moves after.
export const createEnvironmentInputSchema = z.object({
  slug: environmentSlugSchema,
  displayName: z.string().min(1),
});
export type CreateEnvironmentInput = z.infer<
  typeof createEnvironmentInputSchema
>;

export const updateEnvironmentInputSchema = z.object({
  slug: environmentSlugSchema.optional(),
  displayName: z.string().min(1).optional(),
  // Scheduled downscale policy. Only settable to a non-"off" value on
  // non-production environments; the server enforces that against the row
  // (this schema can't see isProduction). See SLEEP_SCHEDULES.
  sleepSchedule: z.enum(SLEEP_SCHEDULES).optional(),
});
export type UpdateEnvironmentInput = z.infer<
  typeof updateEnvironmentInputSchema
>;
