import { z } from "zod";
import { DEFAULT_INGRESS_CLASS, INGRESS_CLASSES } from "../constants";
import { orgIdSchema } from "./identity";
import { cpuQuantitySchema, memoryQuantitySchema } from "./quantity";

export const ingressClassSchema = z.enum(INGRESS_CLASSES);

export const CLUSTER_STATUS = {
  PROVISIONING: "provisioning",
  READY: "ready",
  FAILED: "failed",
  DELETING: "deleting",
} as const;
export const clusterStatusSchema = z.enum(
  Object.values(CLUSTER_STATUS) as [string, ...string[]],
);
export type ClusterStatus =
  (typeof CLUSTER_STATUS)[keyof typeof CLUSTER_STATUS];

export const CLUSTER_KIND = {
  VCLUSTER: "vcluster",
  HOST: "host",
  EXTERNAL: "external",
} as const;
export const clusterKindSchema = z.enum(
  Object.values(CLUSTER_KIND) as [string, ...string[]],
);
export type ClusterKind = (typeof CLUSTER_KIND)[keyof typeof CLUSTER_KIND];

// Pricing/sizing tier. Orthogonal to kind. dedicated implies kind="host".
export const CLUSTER_TIER = {
  HOBBY: "hobby",
  PRO: "pro",
  DEDICATED: "dedicated",
} as const;
export const clusterTierSchema = z.enum([
  CLUSTER_TIER.HOBBY,
  CLUSTER_TIER.PRO,
  CLUSTER_TIER.DEDICATED,
]);
export type ClusterTier = (typeof CLUSTER_TIER)[keyof typeof CLUSTER_TIER];

// Source of truth for tier sizing. plan.ts reads controlPlane from here to
// build vCluster Helm values; the UI tier picker derives its bullets from
// the workload + storage caps. Keeps a single edit point when retuning.
export type TierSpec = {
  title: string;
  subtitle: string;
  controlPlane: {
    cpuRequest: string;
    memoryRequest: string;
    memoryLimit: string;
  };
  workload: {
    cpuRequest: string;
    cpuLimit: string;
    memoryLimit: string;
    pods: number;
    pvcs: number;
    storage: string;
  };
};

export const TIER_SPECS: Record<ClusterTier, TierSpec | null> = {
  [CLUSTER_TIER.HOBBY]: {
    title: "Hobby",
    subtitle: "dev + small projects",
    controlPlane: {
      cpuRequest: "50m",
      memoryRequest: "256Mi",
      memoryLimit: "1Gi",
    },
    workload: {
      cpuRequest: "2",
      cpuLimit: "4",
      memoryLimit: "4Gi",
      pods: 20,
      pvcs: 5,
      storage: "10Gi",
    },
  },
  [CLUSTER_TIER.PRO]: {
    title: "Pro",
    subtitle: "production small/medium",
    controlPlane: {
      cpuRequest: "200m",
      memoryRequest: "512Mi",
      memoryLimit: "4Gi",
    },
    workload: {
      cpuRequest: "8",
      cpuLimit: "16",
      memoryLimit: "32Gi",
      pods: 100,
      pvcs: 20,
      storage: "500Gi",
    },
  },
  // dedicated provisioner not yet built; UI shows it as "Coming soon".
  [CLUSTER_TIER.DEDICATED]: null,
};

// Admin-set per-cluster overrides deep-merged on top of the tier template.
// Kept narrow on purpose: every key here corresponds to a knob the intent
// + tenant-templates already expose.
export const resourceOverridesSchema = z
  .object({
    controlPlane: z
      .object({
        cpuRequest: cpuQuantitySchema,
        memoryRequest: memoryQuantitySchema,
        memoryLimit: memoryQuantitySchema,
      })
      .partial(),
    workload: z
      .object({
        cpuLimit: cpuQuantitySchema,
        memoryLimit: memoryQuantitySchema,
        pods: z.number().int().positive(),
        pvcs: z.number().int().positive(),
        storage: memoryQuantitySchema,
      })
      .partial(),
  })
  .partial();
export type ResourceOverrides = z.infer<typeof resourceOverridesSchema>;

// URL-safe slug: lowercase alphanum + dash, 1-32 chars, no leading/trailing
// dash. Matches what Helm + K8s ns names allow.
export const clusterSlugSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/, {
    message: "lowercase letters, digits, and dashes; no leading/trailing dash",
  });

export const clusterSchema = z.object({
  id: z.string(),
  organizationId: orgIdSchema,
  slug: clusterSlugSchema,
  displayName: z.string().min(1),
  kind: clusterKindSchema,
  tier: clusterTierSchema,
  resourceOverrides: resourceOverridesSchema.nullable(),
  hostNamespace: z.string().min(1),
  vclusterName: z.string().min(1),
  ingressClassName: ingressClassSchema,
  status: clusterStatusSchema,
  statusMessage: z.string().nullable(),
  kubeconfigSecretRef: z.string().nullable(),
  securityTemplateRevision: z.string().nullable(),
  createdAt: z.iso.datetime(),
  readyAt: z.iso.datetime().nullable(),
});
export type Cluster = z.infer<typeof clusterSchema>;

// POST /api/clusters body. The user names the cluster; everything else
// (host namespace, helm release name) is derived deterministically server-
// side from `slug` + the active org's slug.
export const createClusterInputSchema = z.object({
  slug: clusterSlugSchema,
  displayName: z.string().min(1).max(80),
  tier: clusterTierSchema.optional().default(CLUSTER_TIER.HOBBY),
  // Must match the ingress controller on the cluster's host.
  ingressClassName: ingressClassSchema
    .optional()
    .default(DEFAULT_INGRESS_CLASS),
});
export type CreateClusterInput = z.infer<typeof createClusterInputSchema>;

// PATCH /api/clusters/:id/tier body. Plain tier swap; validation of
// upgrade direction + downgrade safety happens server-side.
export const updateClusterTierInputSchema = z.object({
  tier: clusterTierSchema,
});
export type UpdateClusterTierInput = z.infer<
  typeof updateClusterTierInputSchema
>;

// PATCH /api/admin/clusters/:id/resource-overrides body. null = clear.
export const updateResourceOverridesInputSchema = z.object({
  resourceOverrides: resourceOverridesSchema.nullable(),
});
export type UpdateResourceOverridesInput = z.infer<
  typeof updateResourceOverridesInputSchema
>;
