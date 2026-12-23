import { z } from "zod";
import { clusterSlugSchema } from "./cluster";
import { orgIdSchema } from "./identity";

export const DEPLOY_STATUS = {
  PENDING: "pending",
  SYNCING: "syncing",
  HEALTHY: "healthy",
  DEGRADED: "degraded",
  FAILED: "failed",
  // The workload is intentionally scaled to zero replicas: KEDA HTTP
  // scale-to-zero (wakes on request) or a kube-green scheduled sleep window.
  // Live and reversible, not terminal - it flips back as the app wakes.
  IDLE: "idle",
  // A newer push arrived while this deploy was still in flight.
  // Terminal status; the new build-callback creates a fresh row.
  SUPERSEDED: "superseded",
} as const;
export const serviceDeployStatusSchema = z.enum(
  Object.values(DEPLOY_STATUS) as [string, ...string[]],
);
export type ServiceDeployStatus =
  (typeof DEPLOY_STATUS)[keyof typeof DEPLOY_STATUS];

// The statuses in which a deploy has made the workload live. Metering's reserved
// rollup treats a service as reserving its allocated capacity from its first
// deploy that reached one of these. pending/syncing are pre-live; failed/
// superseded are terminal-not-live; idle is scaled-to-zero-but-live (reversible),
// so the workload still holds its slot. Derived from DEPLOY_STATUS - single source.
export const LIVE_DEPLOY_STATUSES = [
  DEPLOY_STATUS.HEALTHY,
  DEPLOY_STATUS.DEGRADED,
  DEPLOY_STATUS.IDLE,
] as const;
export type LiveDeployStatus = (typeof LIVE_DEPLOY_STATUSES)[number];

export const DEPLOY_KIND = {
  SYNTHESIZED: "synthesized",
} as const;
export const serviceDeployKindSchema = z.enum(
  Object.values(DEPLOY_KIND) as [string, ...string[]],
);
export type ServiceDeployKind = (typeof DEPLOY_KIND)[keyof typeof DEPLOY_KIND];

// Carries the deterministic identity of what was applied (image +
// hostname + ns + an integrity digest of the full ServiceManifestInput)
// so the row reads like a deploy receipt even though the K8s objects
// aren't stored here.
export const synthesizedDeploySpecSchema = z.object({
  kind: z.literal(DEPLOY_KIND.SYNTHESIZED),
  imageRef: z.string().min(1),
  hostname: z.string().min(1),
  namespace: z.string().min(1),
  // sha256 of the canonical-JSON ServiceManifestInput. Two deploys
  // with the same digest applied byte-identical objects.
  manifestInputDigest: z.string().length(64),
});
export type SynthesizedDeploySpec = z.infer<typeof synthesizedDeploySpecSchema>;

export const serviceDeploySpecSchema = synthesizedDeploySpecSchema;
export type ServiceDeploySpec = z.infer<typeof serviceDeploySpecSchema>;

export const serviceDeploySchema = z.object({
  id: z.string(),
  organizationId: orgIdSchema,
  clusterId: z.string(),
  slug: clusterSlugSchema,
  kind: serviceDeployKindSchema,
  spec: serviceDeploySpecSchema,
  status: serviceDeployStatusSchema,
  statusMessage: z.string().nullable(),
  appliedRevision: z.string().nullable(),
  triggeredBy: z.string(),
  commitSha: z.string().nullable(),
  commitMessage: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type ServiceDeploy = z.infer<typeof serviceDeploySchema>;

export const createServiceDeployInputSchema = z.object({
  slug: clusterSlugSchema,
  spec: serviceDeploySpecSchema,
});
export type CreateServiceDeployInput = z.infer<
  typeof createServiceDeployInputSchema
>;
