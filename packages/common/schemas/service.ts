import { z } from "zod";
import { SERVICE_CUSTOM_DOMAIN_STATUS } from "../constants";
import { slugify } from "../utils/slugify";
import {
  NETWORK_SCOPES,
  type NetworkScope,
  networkScopeSchema,
} from "./network-scope";
import { upsertServiceEnvVarSchema } from "./service-env-var";
import { SOURCE_KIND, sourceKindSchema } from "./source";
import { tenantCustomDomainSchema } from "./tenant";

// Product-facing lifecycle of a BYO custom domain. Derived from the shared
// SERVICE_CUSTOM_DOMAIN_STATUS closed set so the wire type can't drift from it.
export const serviceCustomDomainStatusSchema = z.enum([
  SERVICE_CUSTOM_DOMAIN_STATUS.PENDING_DNS,
  SERVICE_CUSTOM_DOMAIN_STATUS.VERIFYING,
  SERVICE_CUSTOM_DOMAIN_STATUS.ACTIVE,
  SERVICE_CUSTOM_DOMAIN_STATUS.ERROR,
]);

// Upper bound on env vars supplied inline at creation. The per-environment
// byte cap is the real limit (enforced server-side on write); this just
// keeps the create payload bounded.
export const MAX_CREATE_SERVICE_ENV_VARS = 50;

// GitHub owner/repo. Owner is alphanumeric + hyphen; repo adds `.` and `_`.
// Constrained to GitHub's own charset so the value is safe to interpolate
// into the build Job's `git clone` URL (no shell metacharacters possible).
export const repoFullNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/, "invalid owner/repo");

// Relative build path (Dockerfile path or build context). Restricted to a
// filesystem-safe charset with no leading `/`, no `..` traversal, and no
// shell metacharacters, so it is safe to interpolate into the build Job's
// `sh -c` script and stays inside /workspace.
export const gitBranchSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9_][A-Za-z0-9._/@+#=-]*$/, "invalid branch name");

export const commitShaSchema = z
  .string()
  .regex(/^[0-9a-f]{7,64}$/, "invalid commit SHA");

export const buildPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .regex(/^[A-Za-z0-9._/-]+$/, "invalid path")
  .refine((p) => !p.startsWith("/"), "path must be relative")
  .refine(
    (p) => !p.split("/").includes(".."),
    "path must not contain '..' segments",
  );

// Service kind. Today only "web" is implemented end-to-end; worker/cron
// land later, but the column is
// already typed so the future doesn't require a migration.
export const SERVICE_KIND = {
  WEB: "web",
  WORKER: "worker",
  CRON: "cron",
} as const;
export const serviceKindSchema = z.enum([
  SERVICE_KIND.WEB,
  SERVICE_KIND.WORKER,
  SERVICE_KIND.CRON,
]);
export type ServiceKind = z.infer<typeof serviceKindSchema>;

// How the service's image is produced. Only "dockerfile" is supported;
// "buildpack" and "image" (prebuilt) are not yet.
export const SERVICE_BUILDER = {
  DOCKERFILE: "dockerfile",
  BUILDPACK: "buildpack",
  IMAGE: "image",
} as const;
export const serviceBuilderSchema = z.enum([
  SERVICE_BUILDER.DOCKERFILE,
  SERVICE_BUILDER.BUILDPACK,
  SERVICE_BUILDER.IMAGE,
]);
export type ServiceBuilder = z.infer<typeof serviceBuilderSchema>;

// How a serviceDeploy row was created. Set on the deploy event, not the
// service. "manual" = wizard / API call; "push" = autodeploy; etc.
export const DEPLOY_TRIGGER = {
  MANUAL: "manual",
  PUSH: "push",
  PULL_REQUEST: "pull_request",
  ROLLBACK: "rollback",
  BOT: "bot",
  ENV_CHANGE: "env_change",
} as const;
export const deployTriggerSchema = z.enum([
  DEPLOY_TRIGGER.MANUAL,
  DEPLOY_TRIGGER.PUSH,
  DEPLOY_TRIGGER.PULL_REQUEST,
  DEPLOY_TRIGGER.ROLLBACK,
  DEPLOY_TRIGGER.BOT,
  DEPLOY_TRIGGER.ENV_CHANGE,
]);
export type DeployTrigger = z.infer<typeof deployTriggerSchema>;

// What happens to the running pod when an env var changes (per service).
//   redeploy - same imageRef, refreshed env values (fast: ~30s)
//   rebuild  - new build_job; build-scope vars baked into image (slow: minutes)
//   manual   - no automatic action; user clicks Deploy to apply
export const SERVICE_ENV_CHANGE_STRATEGY = {
  REDEPLOY: "redeploy",
  REBUILD: "rebuild",
  MANUAL: "manual",
} as const;
export const serviceEnvChangeStrategySchema = z.enum([
  SERVICE_ENV_CHANGE_STRATEGY.REDEPLOY,
  SERVICE_ENV_CHANGE_STRATEGY.REBUILD,
  SERVICE_ENV_CHANGE_STRATEGY.MANUAL,
]);
export type ServiceEnvChangeStrategy = z.infer<
  typeof serviceEnvChangeStrategySchema
>;

// Slug: URL-safe, lowercase, kebab. Mirrors cluster slug rules.
export const serviceSlugSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[a-z][a-z0-9-]*[a-z0-9]$/, {
    message: "slug must be lowercase alphanumeric + hyphens, start with letter",
  });

// CPU as k8s quantity: bare integer cores ("1", "2") or millicores ("100m").
// Capped at 64 cores so a tenant typo can't waste the apply pipeline (the
// SSA still rejects, but we'd burn a build first).
const MAX_CPU_MILLICORES = 64_000;
const cpuQuantitySchema = z
  .string()
  .regex(/^[0-9]+m?$/, { message: "cpu must be e.g. 100m or 1" })
  .refine(
    (v) => {
      const millicores = v.endsWith("m")
        ? Number.parseInt(v.slice(0, -1), 10)
        : Number.parseInt(v, 10) * 1000;
      return millicores > 0 && millicores <= MAX_CPU_MILLICORES;
    },
    { message: `cpu must be > 0 and <= ${MAX_CPU_MILLICORES}m (64 cores)` },
  );

// Memory as k8s quantity restricted to Mi/Gi (the units tenants pick from a
// dropdown). Ki/Ti/Pi/Ei rejected to keep the wizard UX bounded. Capped at
// 128Gi same reason as cpu above.
const MAX_MEMORY_MI = 128 * 1024;
const memoryQuantitySchema = z
  .string()
  .regex(/^[0-9]+(Mi|Gi)$/, { message: "memory must be e.g. 256Mi or 1Gi" })
  .refine(
    (v) => {
      const mi = v.endsWith("Gi")
        ? Number.parseInt(v.slice(0, -2), 10) * 1024
        : Number.parseInt(v.slice(0, -2), 10);
      return mi > 0 && mi <= MAX_MEMORY_MI;
    },
    { message: `memory must be > 0 and <= ${MAX_MEMORY_MI}Mi (128Gi)` },
  );

// Wire shape returned by the API. Dates are ISO strings (zod 4
// toJSONSchema can't represent Date); routes serialize at the boundary.
export const serviceSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  projectId: z.string(),
  slug: serviceSlugSchema,
  displayName: z.string(),
  kind: serviceKindSchema,
  repoFullName: z.string().nullable(),
  // GitHub App installation as a GH numeric id, resolved server-side
  // from the provider_credentials cuid2 that the client sends in
  // createServiceInputSchema. Stays a number on the wire so push handler
  // matching against webhook payloads is a direct equality.
  installationId: z.number().int().positive().nullable(),
  defaultBranch: z.string(),
  // Where the build source comes from: a connected git repo, or a tenant-
  // uploaded archive (the archive key itself is server-only, never wired here).
  sourceKind: sourceKindSchema,
  builder: serviceBuilderSchema,
  dockerfilePath: z.string(),
  buildContext: z.string(),
  imageRef: z.string().nullable(),
  port: z.number().int().min(1).max(65535),
  customDomain: tenantCustomDomainSchema.nullable(),
  customDomainStatus: serviceCustomDomainStatusSchema.nullable(),
  networkScope: networkScopeSchema,
  envChangeStrategy: serviceEnvChangeStrategySchema,
  replicas: z.number().int().min(1).max(50).nullable(),
  cpu: cpuQuantitySchema.nullable(),
  // Memory is Guaranteed: the synth pins request == limit (tenant LimitRange
  // ratio invariant), so a single value covers both.
  memory: memoryQuantitySchema.nullable(),
  healthCheckPath: z.string().nullable(),
  healthCheckInitialDelaySeconds: z.number().int().min(0).max(300).nullable(),
  maxReplicas: z.number().int().min(2).max(50).nullable(),
  autoscaleCpuPercent: z.number().int().min(10).max(90).nullable(),
  scaleToZero: z.boolean(),
  deletedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  createdBy: z.string(),
});
export type Service = z.infer<typeof serviceSchema>;

// Shape shared by create + update so route handlers stay DRY. Every field
// is nullable so callers can both set and clear sizing / probes / autoscaling.
const serviceScalingFieldsSchema = {
  replicas: z.number().int().min(1).max(50).nullable().optional(),
  cpu: cpuQuantitySchema.nullable().optional(),
  memory: memoryQuantitySchema.nullable().optional(),
  healthCheckPath: z
    .string()
    .min(1)
    .max(256)
    .regex(/^\/[A-Za-z0-9._~!$&'()*+,;=:@/%-]*$/, {
      message: "path must start with / and use only RFC 3986 path chars",
    })
    .nullable()
    .optional(),
  healthCheckInitialDelaySeconds: z
    .number()
    .int()
    .min(0)
    .max(300)
    .nullable()
    .optional(),
  maxReplicas: z.number().int().min(2).max(50).nullable().optional(),
  autoscaleCpuPercent: z.number().int().min(10).max(90).nullable().optional(),
} as const;

// Cross-field invariant on the scaling block. Autoscaling needs the base
// replica count (its minReplicas) < maxReplicas. Applied to both create +
// update schemas below.
type ScalingShape = {
  replicas?: number | null;
  maxReplicas?: number | null;
};
const hpaMinLessThanMax = (v: ScalingShape) =>
  v.maxReplicas == null || v.replicas == null || v.replicas < v.maxReplicas;
const HPA_MIN_LT_MAX_MSG = {
  message: "replicas (the autoscaling floor) must be < maxReplicas",
  path: ["maxReplicas"],
};

// Scale-to-zero (KEDA HTTP add-on) invariants, checked WITHIN a single
// payload. KEDA owns the Deployment's replica count so it can't coexist with
// the CPU HPA, and only a public app has an Ingress path the interceptor can
// wake. State that spans the payload + the stored row (a patch that enables
// scaleToZero while the row already has maxReplicas set) is caught in the
// service layer, which sees the merged row; zod only sees this payload.
type ScaleToZeroShape = {
  scaleToZero?: boolean;
  maxReplicas?: number | null;
  networkScope?: NetworkScope;
};
const scaleToZeroExcludesHpa = (v: ScaleToZeroShape) =>
  v.scaleToZero !== true || v.maxReplicas == null;
const scaleToZeroRequiresPublic = (v: ScaleToZeroShape) =>
  v.scaleToZero !== true ||
  v.networkScope === undefined ||
  v.networkScope === NETWORK_SCOPES.PUBLIC;
const SCALE_TO_ZERO_HPA_MSG = {
  message:
    "scaleToZero and CPU autoscaling (maxReplicas) are mutually exclusive",
  path: ["scaleToZero"],
};
const SCALE_TO_ZERO_PUBLIC_MSG = {
  message: "scaleToZero requires networkScope = public",
  path: ["scaleToZero"],
};

// POST /api/services body. Only the fields a user supplies at creation;
// builder/port/etc default at the DB layer. Slug is server-derived from
// displayName (see deriveServiceSlug + createWithUniqueSlug).
export const createServiceInputObjectSchema = z.object({
  // Omit to let the server auto-create a fresh 1:1 project from displayName.
  // Provide an existing project's id to land the app in that project (so it
  // can share a namespace with its managed database, etc.).
  projectId: z.string().optional(),
  displayName: z.string().min(1).max(80),
  // Narrowed to WEB at the input boundary: worker/cron have no synth
  // or reconciler today. Widen once those land.
  kind: z.literal(SERVICE_KIND.WEB).default(SERVICE_KIND.WEB),
  repoFullName: repoFullNameSchema.nullable().optional(),
  // cuid2 of the org's provider_credentials row for the GitHub App
  // install. Server resolves to the GH numeric id via
  // githubService.resolveInstallationId before persisting. Kept as a
  // string here so external numeric ids never appear in client payloads.
  installationId: z.string().nullable().optional(),
  defaultBranch: gitBranchSchema.default("main"),
  // git (clone repoFullName) or upload (fetch the uploaded archive).
  sourceKind: sourceKindSchema.default(SOURCE_KIND.GIT),
  // Storage key of a confirmed source upload. Required when
  // sourceKind=upload; ignored otherwise.
  archiveKey: z.string().nullable().optional(),
  builder: serviceBuilderSchema.default(SERVICE_BUILDER.DOCKERFILE),
  dockerfilePath: buildPathSchema.default("Dockerfile"),
  buildContext: buildPathSchema.default("."),
  // Prebuilt image ref (e.g. ghcr.io/owner/repo:tag). Required when
  // builder=image, ignored otherwise. We accept it on every create so the
  // refine() below can validate the dependency.
  imageRef: z.string().trim().min(1).nullable().optional(),
  // No default: an omitted port is a signal, not a value. The server then
  // reads the Dockerfile's EXPOSE and only falls back to DEFAULT_SERVICE_PORT
  // when there is no literal port to find. Defaulting here would erase the
  // difference between "caller chose 3000" and "caller said nothing", which is
  // how MCP-created services silently got a port their image never listens on.
  port: z.number().int().min(1).max(65535).optional(),
  networkScope: networkScopeSchema.default(NETWORK_SCOPES.PUBLIC),
  scaleToZero: z.boolean().default(false),
  // Env vars set inline in the create wizard, applied before the first
  // deploy. Reuses the runtime env-var upsert shape; the server writes them
  // through the same encrypted path the env-vars tab uses.
  envVars: z
    .array(upsertServiceEnvVarSchema)
    .max(MAX_CREATE_SERVICE_ENV_VARS)
    .optional(),
  ...serviceScalingFieldsSchema,
});

export const createServiceInputSchema = createServiceInputObjectSchema
  .refine(hpaMinLessThanMax, HPA_MIN_LT_MAX_MSG)
  .refine(scaleToZeroExcludesHpa, SCALE_TO_ZERO_HPA_MSG)
  .refine(scaleToZeroRequiresPublic, SCALE_TO_ZERO_PUBLIC_MSG)
  .refine(
    (v) =>
      v.builder !== SERVICE_BUILDER.IMAGE ||
      (typeof v.imageRef === "string" && v.imageRef.length > 0),
    {
      message: "imageRef is required when builder is image",
      path: ["imageRef"],
    },
  )
  .refine(
    // A dockerfile build from a git source needs the repo + installation.
    // Upload sources carry no repo (the source is the uploaded archive).
    (v) =>
      v.builder !== SERVICE_BUILDER.DOCKERFILE ||
      v.sourceKind !== SOURCE_KIND.GIT ||
      (typeof v.repoFullName === "string" &&
        typeof v.installationId === "string"),
    {
      message:
        "repoFullName and installationId are required when builder is dockerfile",
      path: ["repoFullName"],
    },
  )
  .refine(
    (v) =>
      v.sourceKind !== SOURCE_KIND.UPLOAD ||
      (typeof v.archiveKey === "string" && v.archiveKey.length > 0),
    {
      message: "archiveKey is required when sourceKind is upload",
      path: ["archiveKey"],
    },
  );
export type CreateServiceInput = z.infer<typeof createServiceInputSchema>;

export function deriveServiceSlug(displayName: string): string {
  return slugify(displayName, "service");
}

// PATCH /api/services/:id body. All fields optional; only mutable ones
// allowed (slug/kind/createdBy/installationId stay immutable post-create).
export const updateServiceInputObjectSchema = z.object({
  envChangeStrategy: serviceEnvChangeStrategySchema.optional(),
  displayName: z.string().min(1).max(80).optional(),
  repoFullName: repoFullNameSchema.nullable().optional(),
  defaultBranch: gitBranchSchema.optional(),
  builder: serviceBuilderSchema.optional(),
  dockerfilePath: buildPathSchema.optional(),
  buildContext: buildPathSchema.optional(),
  port: z.number().int().min(1).max(65535).optional(),
  networkScope: networkScopeSchema.optional(),
  scaleToZero: z.boolean().optional(),
  ...serviceScalingFieldsSchema,
});

export const updateServiceInputSchema = updateServiceInputObjectSchema
  .refine((v) => Object.keys(v).length > 0, {
    message: "patch must include at least one field",
  })
  .refine(hpaMinLessThanMax, HPA_MIN_LT_MAX_MSG)
  .refine(scaleToZeroExcludesHpa, SCALE_TO_ZERO_HPA_MSG)
  .refine(scaleToZeroRequiresPublic, SCALE_TO_ZERO_PUBLIC_MSG);
export type UpdateServiceInput = z.infer<typeof updateServiceInputSchema>;

// GET /api/services query. `slug` narrows to a single row via the
// (projectId, slug) unique index - returns a 0 or 1 element array.
// Used by the /projects/<slug>/services/<slug> route segments to resolve
// the cuid2 id once per page load.
export const listServicesQuerySchema = z.object({
  projectId: z.string(),
  slug: serviceSlugSchema.optional(),
  includeArchived: z.stringbool().optional().default(false),
});
export type ListServicesQuery = z.infer<typeof listServicesQuerySchema>;

// POST /api/services/:id/deploy body. commitSha is optional - when absent the
// intent treats service.defaultBranch as targetRevision (ArgoCD resolves the
// branch HEAD itself). triggeredBy defaults to "manual" for the wizard
// "Deploy" button; the push handler passes "push".
export const deployServiceInputSchema = z.object({
  commitSha: commitShaSchema.optional(),
  commitMessage: z.string().max(200).optional(),
  commitAuthorLogin: z.string().max(40).optional(),
  triggeredBy: deployTriggerSchema.default(DEPLOY_TRIGGER.MANUAL),
  // When the deploy is emitted by the build orchestrator after a
  // successful build, this lets the pod-readiness watcher update the
  // post-deploy Run step on the same build_job. Absent for direct
  // manual deploy clicks (no build_job).
  buildJobId: z.string().optional(),
  // Upload sources only: a freshly-uploaded archive key (already verified
  // via /source-uploads/confirm) to ship as a new version. Replaces the
  // stored archive before the build reads it; ignored for git/image sources.
  archiveKey: z.string().min(1).optional(),
});
export type DeployServiceInput = z.infer<typeof deployServiceInputSchema>;

// POST /api/services/:id/build-callback body. Sent by the tenant's GHA
// workflow after a successful image push. Bearer-authenticated with the
// per-service deploy token. imageRef is the full pullable ref; commitSha
// is the commit the image was built from.
export const buildCallbackInputSchema = z.object({
  commitSha: z.string().min(7).max(64),
  imageRef: z.string().min(1).max(500),
  commitMessage: z.string().max(200).optional(),
  commitAuthorLogin: z.string().max(40).optional(),
});
export type BuildCallbackInput = z.infer<typeof buildCallbackInputSchema>;

// Returned by POST /api/services/:id/deploy-token. The plaintext token
// appears in the response exactly once; the DB only ever stores its
// sha256 hash. Callers must store it in the tenant repo's GitHub Actions
// secrets immediately or re-issue.
export const issueDeployTokenResponseSchema = z.object({
  id: z.string(),
  token: z.string(),
  createdAt: z.iso.datetime(),
});
export type IssueDeployTokenResponse = z.infer<
  typeof issueDeployTokenResponseSchema
>;
