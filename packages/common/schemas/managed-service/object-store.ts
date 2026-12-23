import { z } from "zod";
import { MANAGED_SERVICE_KIND } from "./shared";

// Per-tenant R2 bucket provisioned via Cloudflare API. No K8s objects;
// bucket lives in R2. The fields objectStoreInputSchema omits are written
// back to the row after provisioning succeeds; clients cannot set them.
export const objectStoreSpecSchema = z.object({
  kind: z.literal(MANAGED_SERVICE_KIND.OBJECT_STORE),
  // FK to provider_credentials row of kind=cloudflare. If set, the
  // bucket lands in the tenant's CF account; else platform mode using
  // CF_ACCOUNT_ID + CF_ACCOUNT_API_TOKEN from env.
  cloudflareCredentialId: z.string().optional(),
  // Globally unique within the target CF account. Defaults to
  // `stackberth-<org>-<project>-<service>` when omitted.
  bucketName: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/,
      "3-63 lowercase letters, digits or dashes",
    )
    .optional(),
  region: z.string().optional(),
  accessKeyId: z.string().optional(),
  secretAccessKeyCt: z.string().optional(),
  endpoint: z.string().optional(),
  cfApiTokenId: z.string().optional(),
});
export type ObjectStoreSpec = z.infer<typeof objectStoreSpecSchema>;

export const objectStoreInputSchema = objectStoreSpecSchema.omit({
  accessKeyId: true,
  secretAccessKeyCt: true,
  endpoint: true,
  cfApiTokenId: true,
});
