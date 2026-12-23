import type { CloudflareClient } from "./client";
import {
  type AccountToken,
  CloudflareHttpError,
  type TokenPolicy,
} from "./types";

export type IssueR2BucketTokenInput = {
  accountId: string;
  bucketName: string;
  // Default jurisdiction; pass when the bucket lives in EU/FedRAMP.
  jurisdiction?: "default" | "eu" | "fedramp";
  label: string;
  // Cloudflare permission_group id for "Workers R2 Storage Bucket Item
  // Write". Not published in the docs as a string; the operator must
  // fetch it once via GET /accounts/{id}/api_tokens/permission_groups
  // and pipe it in via env (CF_R2_BUCKET_WRITE_PERMISSION_GROUP_ID).
  permissionGroupId: string;
};

// POST /accounts/{account_id}/tokens
// https://developers.cloudflare.com/fundamentals/api/how-to/create-via-api/
// Resource string format per developers.cloudflare.com/r2/api/tokens/:
//   com.cloudflare.edge.r2.bucket.<ACCOUNT_ID>_<JURISDICTION>_<BUCKET_NAME>
export async function issueR2BucketToken(
  client: CloudflareClient,
  input: IssueR2BucketTokenInput,
): Promise<AccountToken> {
  const jurisdiction = input.jurisdiction ?? "default";
  const resource = `com.cloudflare.edge.r2.bucket.${input.accountId}_${jurisdiction}_${input.bucketName}`;
  const policies: TokenPolicy[] = [
    {
      effect: "allow",
      resources: { [resource]: "*" },
      permission_groups: [{ id: input.permissionGroupId }],
    },
  ];
  return client.request<AccountToken>(`/accounts/${input.accountId}/tokens`, {
    method: "POST",
    body: { name: input.label, policies },
  });
}

export type RevokeAccountTokenInput = {
  accountId: string;
  tokenId: string;
};

export type RevokeAccountTokenResult = "revoked" | "not_found";

// DELETE /accounts/{account_id}/tokens/{token_id}
// https://developers.cloudflare.com/api/resources/accounts/subresources/tokens/methods/delete/
// "Destroy an Account Owned API token." 404 swallowed for idempotency.
export async function revokeAccountToken(
  client: CloudflareClient,
  input: RevokeAccountTokenInput,
): Promise<RevokeAccountTokenResult> {
  try {
    await client.request<unknown>(
      `/accounts/${input.accountId}/tokens/${encodeURIComponent(input.tokenId)}`,
      { method: "DELETE" },
    );
    return "revoked";
  } catch (e) {
    if (e instanceof CloudflareHttpError && e.status === 404)
      return "not_found";
    throw e;
  }
}
