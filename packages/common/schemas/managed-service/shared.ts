import { z } from "zod";

// First-class managed services (Postgres / Valkey / Object Store). Generic
// templates will live in a separate table.
export const MANAGED_SERVICE_KIND = {
  POSTGRES: "postgres",
  REDIS: "redis",
  OBJECT_STORE: "object-store",
} as const;
export const managedServiceKindSchema = z.enum([
  MANAGED_SERVICE_KIND.POSTGRES,
  MANAGED_SERVICE_KIND.REDIS,
  MANAGED_SERVICE_KIND.OBJECT_STORE,
]);
export type ManagedServiceKind = z.infer<typeof managedServiceKindSchema>;

// Kinds whose handler reconciles a public/workspace external reach against the
// live cluster (public -> LoadBalancer, workspace -> reach NetworkPolicy).
// Adding reach reconciliation to a kind = list it here + implement the
// handler's reconcileScope.
export const SCOPE_REACH_CAPABLE_KINDS: readonly ManagedServiceKind[] = [
  MANAGED_SERVICE_KIND.POSTGRES,
];

export const MANAGED_SERVICE_STATUS = {
  PENDING: "pending",
  SYNCING: "syncing",
  HEALTHY: "healthy",
  FAILED: "failed",
  // A newer create-with-same-slug supersedes an older in-flight row.
  SUPERSEDED: "superseded",
} as const;
export const managedServiceStatusSchema = z.enum([
  MANAGED_SERVICE_STATUS.PENDING,
  MANAGED_SERVICE_STATUS.SYNCING,
  MANAGED_SERVICE_STATUS.HEALTHY,
  MANAGED_SERVICE_STATUS.FAILED,
  MANAGED_SERVICE_STATUS.SUPERSEDED,
]);
export type ManagedServiceStatus = z.infer<typeof managedServiceStatusSchema>;

// State machine for a long-running credential rotation. Lives in the
// managed_service.password_rotation JSONB column. Concurrency guard:
// atomic UPDATE WHERE state = $expected.
export const PASSWORD_ROTATION_STATE = {
  IDLE: "idle",
  PENDING: "pending",
  APPLYING: "applying",
  FAILED: "failed",
} as const;
export const passwordRotationStateSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal(PASSWORD_ROTATION_STATE.IDLE) }),
  z.object({
    state: z.literal(PASSWORD_ROTATION_STATE.PENDING),
    startedAt: z.string().datetime(),
  }),
  z.object({
    state: z.literal(PASSWORD_ROTATION_STATE.APPLYING),
    startedAt: z.string().datetime(),
  }),
  z.object({
    state: z.literal(PASSWORD_ROTATION_STATE.FAILED),
    startedAt: z.string().datetime(),
    lastError: z.string(),
  }),
]);
export type PasswordRotationState = z.infer<typeof passwordRotationStateSchema>;
export type PasswordRotationStateName =
  (typeof PASSWORD_ROTATION_STATE)[keyof typeof PASSWORD_ROTATION_STATE];

// Slug: URL-safe, same rules as service.slug.
export const managedServiceSlugSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[a-z][a-z0-9-]*[a-z0-9]$/, {
    message: "slug must be lowercase alphanumeric + hyphens, start with letter",
  });

// Shared k8s quantity validators used by spec schemas. Bounds mirror
// the same caps used in @aliturki/stackberth-common/schemas/service.ts so a tenant
// can't burn the apply pipeline with absurd values that SSA would
// reject (max 64 cores CPU, 128Gi memory, 500Gi storage).
const MAX_CPU_MILLICORES = 64_000;
const MAX_MEMORY_MI = 128 * 1024;
const MAX_STORAGE_MI = 500 * 1024;

function cpuToMillicores(v: string): number {
  return v.endsWith("m")
    ? Number.parseInt(v.slice(0, -1), 10)
    : Number.parseInt(v, 10) * 1000;
}
function quantityToMi(v: string): number {
  return v.endsWith("Gi")
    ? Number.parseInt(v.slice(0, -2), 10) * 1024
    : Number.parseInt(v.slice(0, -2), 10);
}

export const cpuQty = z
  .string()
  .regex(/^[0-9]+m?$/, { message: "cpu must be e.g. 100m or 1" })
  .refine(
    (v) => {
      const m = cpuToMillicores(v);
      return m > 0 && m <= MAX_CPU_MILLICORES;
    },
    { message: `cpu must be > 0 and <= ${MAX_CPU_MILLICORES}m (64 cores)` },
  );

export const memQty = z
  .string()
  .regex(/^[0-9]+(Mi|Gi)$/, { message: "memory must be e.g. 256Mi or 1Gi" })
  .refine(
    (v) => {
      const mi = quantityToMi(v);
      return mi > 0 && mi <= MAX_MEMORY_MI;
    },
    { message: `memory must be > 0 and <= ${MAX_MEMORY_MI}Mi (128Gi)` },
  );

export const storageQty = z
  .string()
  .regex(/^[0-9]+(Mi|Gi)$/, { message: "storage must be e.g. 10Gi" })
  .refine(
    (v) => {
      const mi = quantityToMi(v);
      return mi > 0 && mi <= MAX_STORAGE_MI;
    },
    { message: `storage must be > 0 and <= ${MAX_STORAGE_MI}Mi (500Gi)` },
  );
