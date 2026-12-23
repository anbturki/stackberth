import { z } from "zod";
import { templateAttachTargetSchema } from "./attach";
import {
  templateCategorySchema,
  templateIconSchema,
  templateSlugSchema,
  templateVisibilitySchema,
} from "./shared";
import { templateSpecSchema } from "./spec";

export const createTemplateInstanceInputSchema = z.object({
  projectId: z.string(),
  environmentId: z.string().optional(),
  templateVersionId: z.string(),
  slug: templateSlugSchema,
  displayName: z.string().min(1).max(80).optional(),
  overrides: z.record(z.string(), z.unknown()).default({}),
  attachToAllServices: z.boolean().default(false),
  attachTargets: z.array(templateAttachTargetSchema).default([]),
});
export type CreateTemplateInstanceInput = z.infer<
  typeof createTemplateInstanceInputSchema
>;

export const updateTemplateInstanceInputSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  overrides: z.record(z.string(), z.unknown()).optional(),
  attachToAllServices: z.boolean().optional(),
  attachTargets: z.array(templateAttachTargetSchema).optional(),
});
export type UpdateTemplateInstanceInput = z.infer<
  typeof updateTemplateInstanceInputSchema
>;

export const upgradeTemplateInstanceInputSchema = z.object({
  templateVersionId: z.string(),
});
export type UpgradeTemplateInstanceInput = z.infer<
  typeof upgradeTemplateInstanceInputSchema
>;

export const listTemplateInstancesQuerySchema = z.object({
  projectId: z.string(),
});
export type ListTemplateInstancesQuery = z.infer<
  typeof listTemplateInstancesQuerySchema
>;

export const createTemplateInputSchema = z.object({
  slug: templateSlugSchema,
  displayName: z.string().min(1).max(80),
  description: z.string().min(1).max(400),
  category: templateCategorySchema,
  icon: templateIconSchema,
  visibility: templateVisibilitySchema.default("private"),
});
export type CreateTemplateInput = z.infer<typeof createTemplateInputSchema>;

export const updateTemplateInputSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  description: z.string().min(1).max(400).optional(),
  category: templateCategorySchema.optional(),
  icon: templateIconSchema.optional(),
  visibility: templateVisibilitySchema.optional(),
});
export type UpdateTemplateInput = z.infer<typeof updateTemplateInputSchema>;

export const createTemplateVersionInputSchema = z.object({
  version: z.string().min(1).max(40),
  spec: templateSpecSchema,
});
export type CreateTemplateVersionInput = z.infer<
  typeof createTemplateVersionInputSchema
>;

export const updateTemplateVersionInputSchema = z.object({
  deprecate: z.boolean().optional(),
  remove: z.boolean().optional(),
});
export type UpdateTemplateVersionInput = z.infer<
  typeof updateTemplateVersionInputSchema
>;
