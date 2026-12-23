import { z } from "zod";

export const TEMPLATE_VISIBILITY = {
  PRIVATE: "private",
  PUBLIC: "public",
} as const;
export const templateVisibilitySchema = z.enum([
  TEMPLATE_VISIBILITY.PRIVATE,
  TEMPLATE_VISIBILITY.PUBLIC,
]);
export type TemplateVisibility = z.infer<typeof templateVisibilitySchema>;

export const TEMPLATE_INSTANCE_STATUS = {
  PENDING: "pending",
  APPLYING: "applying",
  HEALTHY: "healthy",
  FAILED: "failed",
} as const;
export const templateInstanceStatusSchema = z.enum([
  TEMPLATE_INSTANCE_STATUS.PENDING,
  TEMPLATE_INSTANCE_STATUS.APPLYING,
  TEMPLATE_INSTANCE_STATUS.HEALTHY,
  TEMPLATE_INSTANCE_STATUS.FAILED,
]);
export type TemplateInstanceStatus = z.infer<
  typeof templateInstanceStatusSchema
>;

export const TEMPLATE_ATTACH_TARGET_KIND = {
  SERVICE: "service",
  TEMPLATE_INSTANCE: "template_instance",
} as const;
export const templateAttachTargetKindSchema = z.enum([
  TEMPLATE_ATTACH_TARGET_KIND.SERVICE,
  TEMPLATE_ATTACH_TARGET_KIND.TEMPLATE_INSTANCE,
]);
export type TemplateAttachTargetKind = z.infer<
  typeof templateAttachTargetKindSchema
>;

export const templateSlugSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[a-z][a-z0-9-]*[a-z0-9]$/, {
    message: "slug must be lowercase alphanumeric + hyphens, start with letter",
  });

export const templateCategorySchema = z.string().min(1).max(40);

export const templateIconSchema = z.string().min(1).max(60).nullable();
