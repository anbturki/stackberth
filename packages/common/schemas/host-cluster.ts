import { z } from "zod";
import { CAPACITY_AUTOSIZE_MODES, CLUSTER_REACH_MODES } from "../constants";
import { slugify } from "../utils/slugify";
import {
  CLUSTER_TIER,
  clusterTierSchema,
  resourceOverridesSchema,
} from "./cluster";

// IPv4 dotted-quad with per-octet range check. Operator-supplied ingress IPs.
const OCTET = "(25[0-5]|2[0-4]\\d|1?\\d?\\d)";
export const ipv4Schema = z
  .string()
  .regex(new RegExp(`^${OCTET}\\.${OCTET}\\.${OCTET}\\.${OCTET}$`), {
    message: "must be an IPv4 address",
  });

export const clusterReachModeSchema = z.enum(CLUSTER_REACH_MODES);

const MAX_INGRESS_IPS = 16;

export const hostClusterSlugSchema = z
  .string()
  .min(2)
  .max(40)
  .regex(/^[a-z][a-z0-9-]*[a-z0-9]$/, {
    message:
      "lowercase letters/digits/hyphens; must start with a letter and end alphanumeric",
  });

// Tenant only types a display name; the server derives the slug and
// retries with `-2`, `-3`, ... on collision.
const emptyToUndefined = (v: string | undefined) =>
  v?.trim() === "" ? undefined : v;

export const createHostClusterInputSchema = z.object({
  tenantId: z.string().min(1),
  displayName: z.string().min(1).max(80),
  region: z.preprocess(
    emptyToUndefined,
    z.string().max(64).default("us-east-1"),
  ),
  provider: z.preprocess(emptyToUndefined, z.string().max(32).default("aws")),
  reachMode: clusterReachModeSchema.default("public-ip"),
  // Public IP(s) of the cluster's ingress node(s). Used by the per-tenant
  // wildcard DNS when reachMode="public-ip"; may be empty at create and
  // filled in once the node has a (stable) public IP.
  ingressPublicIps: z.array(ipv4Schema).max(MAX_INGRESS_IPS).default([]),
  // Pricing/sizing tier for this tenant's cluster: drives the per-namespace
  // ResourceQuota + LimitRange the deploy path synthesizes. Defaults to hobby;
  // the setter rejects `dedicated` until it is sized.
  tier: clusterTierSchema.default(CLUSTER_TIER.HOBBY),
});
export type CreateHostClusterInput = z.infer<
  typeof createHostClusterInputSchema
>;

export function deriveHostClusterSlug(displayName: string): string {
  return slugify(displayName, "host");
}

export const attachKubeconfigInputSchema = z.object({
  kubeconfigYaml: z.string().min(1),
});
export type AttachKubeconfigInput = z.infer<typeof attachKubeconfigInputSchema>;

// Slug stays immutable post-create (drives apiserver hostname + Tailscale tag).
// displayName is always editable. tenantId is editable only while the host has
// no live Tailscale OAuth client tied to the old tenant's tag (states `pending`
// + `failed`); the service refuses tenant change for `ready`/`active` rows
// since the live tag would orphan.
export const updateHostClusterInputSchema = z.object({
  displayName: z.string().min(1).max(80),
  tenantId: z.string().min(1).optional(),
  reachMode: clusterReachModeSchema.optional(),
  ingressPublicIps: z.array(ipv4Schema).max(MAX_INGRESS_IPS).optional(),
  capacityAutosizeMode: z.enum(CAPACITY_AUTOSIZE_MODES).optional(),
  // Tier swap (admin). `dedicated` is rejected server-side until sized.
  tier: clusterTierSchema.optional(),
  // Admin-only deep-merge overrides on top of the tier template; null clears.
  // Quantities are validated at the schema edge; floor coupling is enforced in
  // the service so a too-small ceiling can't wedge the namespace LimitRange.
  resourceOverrides: resourceOverridesSchema.nullable().optional(),
});
export type UpdateHostClusterInput = z.infer<
  typeof updateHostClusterInputSchema
>;
