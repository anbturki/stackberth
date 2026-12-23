import { z } from "zod";
import { clusterSlugSchema } from "./cluster";
import { orgIdSchema } from "./identity";

// Reserved at the URL root because the project slug IS the top-level
// route segment (Railway-shaped flat URLs). A project named "admin"
// would shadow /admin; a project named "projects" would shadow the
// project list page. Keep this list in sync with the top-level files
// under apps/web/app/.
export const RESERVED_PROJECT_SLUGS = new Set<string>([
  "admin",
  "api",
  "credentials",
  "dashboard",
  "databases",
  "integrations",
  "new",
  "projects",
  "settings",
  "sign-in",
  "sign-up",
  "templates",
  "usage",
]);

// Same slug shape as cluster (K8s-name-compatible: the project slug is
// part of generated tenant app hostnames `<svc>-<project>-<org>.<tenant-zone>`),
// plus a reserved-word check so the slug doesn't shadow top-level routes.
export const projectSlugSchema = clusterSlugSchema.refine(
  (s) => !RESERVED_PROJECT_SLUGS.has(s),
  { message: "slug is reserved by the platform" },
);

// Per-project NetworkPolicy posture. `deny_by_default` puts the host-side
// NP fence around the project's pods (intra-env reach only); `allow_all`
// is an explicit opt-out for projects that need cross-namespace traffic
// the fence would block.
export const PROJECT_NETWORK_POLICY_POSTURE = {
  DENY_BY_DEFAULT: "deny_by_default",
  ALLOW_ALL: "allow_all",
} as const;
export const projectNetworkPolicyPostureSchema = z.enum([
  PROJECT_NETWORK_POLICY_POSTURE.ALLOW_ALL,
  PROJECT_NETWORK_POLICY_POSTURE.DENY_BY_DEFAULT,
]);
export type ProjectNetworkPolicyPosture = z.infer<
  typeof projectNetworkPolicyPostureSchema
>;

export const projectSchema = z.object({
  id: z.string(),
  organizationId: orgIdSchema,
  slug: projectSlugSchema,
  displayName: z.string().min(1),
  clusterId: z.string(),
  networkPolicyPosture: projectNetworkPolicyPostureSchema,
  deletedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  createdBy: z.string(),
});
export type Project = z.infer<typeof projectSchema>;

// Tenant only types a name; the server derives the slug from it and
// dedups against reserved words + existing rows.
export const createProjectInputSchema = z.object({
  displayName: z.string().min(1).max(80),
});
export type CreateProjectInput = z.infer<typeof createProjectInputSchema>;

// Derive a slug candidate from a display name. Output matches
// projectSlugSchema's shape but may collide or hit reserved words -
// the create flow handles those by appending -2, -3, ... .
export function deriveProjectSlug(displayName: string): string {
  const sanitised = displayName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
  return sanitised || "project";
}

export const updateProjectInputSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
});
export type UpdateProjectInput = z.infer<typeof updateProjectInputSchema>;

// `deleted=true` flips the list to soft-deleted projects only (the
// "Deleted" view on /projects). Default lists active rows. Mutually
// exclusive: there's no "both" view by design.
export const listProjectsQuerySchema = z.object({
  deleted: z.stringbool().optional().default(false),
});
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;
