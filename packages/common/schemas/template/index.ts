import { z } from "zod";
import { orgIdSchema } from "../identity";
import { templateAttachTargetSchema } from "./attach";
import {
  templateCategorySchema,
  templateIconSchema,
  templateInstanceStatusSchema,
  templateSlugSchema,
  templateVisibilitySchema,
} from "./shared";
import { templateSpecSchema } from "./spec";

export * from "./attach";
export * from "./inputs";
export * from "./shared";
export * from "./spec";

export const templateSchema = z.object({
  id: z.string(),
  organizationId: orgIdSchema.nullable(),
  slug: templateSlugSchema,
  displayName: z.string(),
  description: z.string(),
  category: templateCategorySchema,
  icon: templateIconSchema,
  visibility: templateVisibilitySchema,
  createdBy: z.string().nullable(),
  deletedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Template = z.infer<typeof templateSchema>;

export const templateVersionSchema = z.object({
  id: z.string(),
  templateId: z.string(),
  version: z.string().min(1).max(40),
  spec: templateSpecSchema,
  deprecatedAt: z.iso.datetime().nullable(),
  removedAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime(),
});
export type TemplateVersion = z.infer<typeof templateVersionSchema>;

export const templateInstanceSchema = z.object({
  id: z.string(),
  organizationId: orgIdSchema,
  projectId: z.string(),
  environmentId: z.string(),
  templateId: z.string(),
  templateVersionId: z.string(),
  slug: templateSlugSchema,
  displayName: z.string(),
  overrides: z.record(z.string(), z.unknown()),
  status: templateInstanceStatusSchema,
  statusMessage: z.string().nullable(),
  attachToAllServices: z.boolean(),
  attachTargets: z.array(templateAttachTargetSchema),
  deletedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type TemplateInstance = z.infer<typeof templateInstanceSchema>;
