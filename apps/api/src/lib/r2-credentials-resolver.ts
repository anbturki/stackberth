import { config } from "@aliturki/stackberth-common/config";
import type { OrgId, ProviderId } from "@aliturki/stackberth-common/schemas";
import { providerCredentialRepository } from "@aliturki/stackberth-db";
import { ConflictError, NotFoundError } from "./errors";

export type ResolvedCfCredentials = {
  accountId: string;
  apiToken: string;
  bucketWritePermissionGroupId: string;
  source: "tenant" | "platform";
};

// Returns the CF credentials to use for an object-store provisioning call.
// Tenant mode (cloudflareCredentialId set) reads from provider_credentials;
// platform mode falls back to env. Throws when neither is usable.
function requireBucketWritePermissionGroupId(): string {
  const id = config.CF_R2_BUCKET_WRITE_PERMISSION_GROUP_ID;
  if (!id) {
    throw new ConflictError(
      "CF_R2_BUCKET_WRITE_PERMISSION_GROUP_ID unset. Run GET /accounts/{id}/api_tokens/permission_groups, find 'Workers R2 Storage Bucket Item Write', and set CF_R2_BUCKET_WRITE_PERMISSION_GROUP_ID.",
      "object_store.permission_group_id_missing",
    );
  }
  return id;
}

export async function resolveCloudflareApiCredentials(
  orgId: OrgId,
  cloudflareCredentialId: string | undefined,
): Promise<ResolvedCfCredentials> {
  const bucketWritePermissionGroupId = requireBucketWritePermissionGroupId();
  if (cloudflareCredentialId) {
    const row = await providerCredentialRepository.getById(
      cloudflareCredentialId as ProviderId,
      orgId,
    );
    if (!row) {
      throw new NotFoundError("Cloudflare credential");
    }
    const payload = await providerCredentialRepository.getDecryptedPayload(
      cloudflareCredentialId as ProviderId,
      orgId,
    );
    if (!payload || payload.kind !== "api-key") {
      throw new ConflictError(
        `Credential ${cloudflareCredentialId} payload kind must be 'api-key'`,
        "object_store.wrong_credential_auth_method",
      );
    }
    return {
      accountId: row.account,
      apiToken: payload.token,
      bucketWritePermissionGroupId,
      source: "tenant",
    };
  }
  const accountId = config.CF_ACCOUNT_ID;
  const apiToken = config.CF_ACCOUNT_API_TOKEN;
  if (!accountId || !apiToken) {
    throw new ConflictError(
      "Platform R2 credentials unset (CF_ACCOUNT_ID + CF_ACCOUNT_API_TOKEN). Connect a tenant Cloudflare credential or configure platform mode.",
      "object_store.platform_creds_missing",
    );
  }
  return {
    accountId,
    apiToken,
    bucketWritePermissionGroupId,
    source: "platform",
  };
}
