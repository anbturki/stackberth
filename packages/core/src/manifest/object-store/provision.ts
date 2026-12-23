import { createHash } from "node:crypto";
import {
  createCloudflareClient,
  createR2Bucket,
  issueR2BucketToken,
} from "../../clients/cloudflare";
import { defaultBucketName } from "./naming";
import type {
  ObjectStoreProvisionInput,
  ObjectStoreProvisionResult,
} from "./types";

// Cloudflare R2 access key derivation, per developers.cloudflare.com/r2/api/tokens/:
//   access_key_id = token.id
//   secret_access_key = SHA-256(token.value) as lowercase hex
// The raw token.value is "only shown once" - we hash + discard it here.
function deriveSecretAccessKey(tokenValue: string): string {
  return createHash("sha256").update(tokenValue).digest("hex");
}

function endpointFor(accountId: string): string {
  return `https://${accountId}.r2.cloudflarestorage.com`;
}

export async function provisionObjectStore(
  input: ObjectStoreProvisionInput,
): Promise<ObjectStoreProvisionResult> {
  const bucketName =
    input.bucketName ??
    defaultBucketName(input.orgSlug, input.projectSlug, input.serviceSlug);
  const client = createCloudflareClient(input.apiToken);
  const bucket = await createR2Bucket(client, {
    accountId: input.accountId,
    name: bucketName,
  });
  const token = await issueR2BucketToken(client, {
    accountId: input.accountId,
    bucketName: bucket.name ?? bucketName,
    label: input.tokenLabel,
    permissionGroupId: input.bucketWritePermissionGroupId,
  });
  return {
    bucketName: bucket.name ?? bucketName,
    accessKeyId: token.id,
    secretAccessKey: deriveSecretAccessKey(token.value),
    endpoint: endpointFor(input.accountId),
    region: input.region ?? "auto",
    apiTokenId: token.id,
  };
}
