import { z } from "zod";
import { PLATFORM_ROOT_DOMAIN } from "../constants";
import { slugify } from "../utils/slugify";

// Slug becomes the tenant subdomain; reserved labels would shadow platform
// hosts or impersonate the platform brand (stackberth is the platform
// tenant's own slug).
export const RESERVED_TENANT_SLUGS = new Set<string>([
  "admin",
  "api",
  "console",
  "dev",
  "stackberth",
  "stackberth",
  "mail",
  "www",
]);

export const tenantSlugSchema = z
  .string()
  .min(2)
  .max(32)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, {
    message:
      "lowercase letters, digits, and hyphens; cannot start or end with -",
  })
  .refine((s) => !RESERVED_TENANT_SLUGS.has(s), {
    message: "slug is reserved by the platform",
  });

// Same shape as the slug (RFC 1123 single label) - editable post-create,
// independent of the immutable slug. Becomes the DNS name on the platform
// zone (e.g. "acme" -> "acme.example.com").
export const tenantSubdomainSchema = z
  .string()
  .min(2)
  .max(32)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, {
    message:
      "lowercase letters, digits, and hyphens; cannot start or end with -",
  })
  .refine((s) => !RESERVED_TENANT_SLUGS.has(s), {
    message: "subdomain is reserved by the platform",
  });

// Accepts hex (#rgb/#rgba/#rrggbb/#rrggbbaa) and any CSS color function
// (rgb/rgba/hsl/hsla/hwb/lab/lch/oklab/oklch/color/color-mix). The browser is
// the final validator: we render via `style.backgroundColor = value`, which
// rejects garbage silently. The 256-char cap is a sanity guard.
export const tenantColorSchema = z
  .string()
  .min(2)
  .max(256)
  .regex(
    /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|[a-z][a-z-]*\([^)]*\))$/i,
    {
      message:
        "must be a hex color (#1abc9c) or CSS color function (oklch(...), rgb(...), hsl(...), ...)",
    },
  );

const PLATFORM_ROOT_SUFFIX = `.${PLATFORM_ROOT_DOMAIN}`;

export const tenantCustomDomainSchema = z
  .string()
  .min(3)
  .max(253)
  .regex(
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/,
    {
      message: "lowercase hostname with at least one dot",
    },
  )
  .refine(
    (d) => d !== PLATFORM_ROOT_DOMAIN && !d.endsWith(PLATFORM_ROOT_SUFFIX),
    { message: "custom domain cannot be on the platform root" },
  );

// z.url() accepts javascript:; narrow to http(s) so it renders safely as <a href>/<img src>.
export const tenantLogoUrlSchema = z
  .string()
  .url()
  .refine(
    (s) => {
      try {
        const u = new URL(s);
        return u.protocol === "https:" || u.protocol === "http:";
      } catch {
        return false;
      }
    },
    { message: "must be an http or https URL" },
  );

export const tenantSchema = z.object({
  id: z.string(),
  slug: tenantSlugSchema,
  displayName: z.string().min(1).max(80),
  logoUrl: tenantLogoUrlSchema.nullable(),
  primaryColor: tenantColorSchema.nullable(),
  secondaryColor: tenantColorSchema.nullable(),
  customDomain: tenantCustomDomainSchema.nullable(),
  subdomain: tenantSubdomainSchema.nullable(),
  hostClusterId: z.string().nullable(),
  whiteLabel: z.boolean(),
  allowSelfServeSignup: z.boolean(),
  deletedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Tenant = z.infer<typeof tenantSchema>;

// Admin only types a display name; the server derives the slug and
// retries with `-2`, `-3`, ... on collision. Slug stays immutable post-create.
// `subdomain` is optional on create (server defaults to the derived slug);
// editable post-create via updateTenantInputSchema.
export const createTenantInputSchema = z.object({
  displayName: z.string().min(1).max(80),
  logoUrl: tenantLogoUrlSchema.optional().nullable(),
  primaryColor: tenantColorSchema.optional().nullable(),
  secondaryColor: tenantColorSchema.optional().nullable(),
  customDomain: tenantCustomDomainSchema.optional().nullable(),
  subdomain: tenantSubdomainSchema.optional().nullable(),
  hostClusterId: z.string().optional().nullable(),
  whiteLabel: z.boolean().optional().default(false),
  allowSelfServeSignup: z.boolean().optional().default(false),
});
export type CreateTenantInput = z.infer<typeof createTenantInputSchema>;

export const updateTenantInputSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  logoUrl: tenantLogoUrlSchema.nullable().optional(),
  primaryColor: tenantColorSchema.nullable().optional(),
  secondaryColor: tenantColorSchema.nullable().optional(),
  customDomain: tenantCustomDomainSchema.nullable().optional(),
  subdomain: tenantSubdomainSchema.nullable().optional(),
  hostClusterId: z.string().nullable().optional(),
  whiteLabel: z.boolean().optional(),
  allowSelfServeSignup: z.boolean().optional(),
});
export type UpdateTenantInput = z.infer<typeof updateTenantInputSchema>;

// Brand-only projection injected as a header by the web proxy after host resolution.
// Stays narrow on purpose: nothing here is secret, and the web layer must not depend
// on fields it doesn't render.
// Derived from tenantSchema so a future brand-relevant field is opt-in here
// rather than silently absent. Slug override skips the creation-only reserved
// labels refine since "stackberth" is already in use as the existing row's slug.
export const tenantBrandSchema = tenantSchema
  .pick({
    id: true,
    displayName: true,
    logoUrl: true,
    primaryColor: true,
    secondaryColor: true,
    whiteLabel: true,
  })
  .extend({
    slug: z.string().min(1).max(64),
    googleSignIn: z.boolean(),
  });
export type TenantBrand = z.infer<typeof tenantBrandSchema>;

export function deriveTenantSlug(displayName: string): string {
  return slugify(displayName, "tenant");
}

export function deriveTenantSubdomain(displayName: string): string {
  return slugify(displayName, "tenant");
}
