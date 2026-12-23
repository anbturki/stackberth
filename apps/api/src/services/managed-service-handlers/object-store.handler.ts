import {
  MANAGED_SERVICE_STATUS,
  type ObjectStoreSpec,
  type OrgId,
} from "@aliturki/stackberth-common/schemas";
import { cloudflare } from "@aliturki/stackberth-core/clients";
import { objectStore } from "@aliturki/stackberth-core/manifest";
import {
  decryptValue,
  encryptValue,
  type ManagedServiceRow,
  managedServicesRepository,
  unwrapOrgDek,
} from "@aliturki/stackberth-db";
import { ConflictError } from "../../lib/errors";
import { resolveCloudflareApiCredentials } from "../../lib/r2-credentials-resolver";
import {
  MANAGED_CREDENTIAL_KIND,
  type ManagedKindHandler,
  type ObjectStoreCredentials,
} from "./types";

const S3_SUFFIXES = [
  "_ENDPOINT",
  "_BUCKET",
  "_ACCESS_KEY_ID",
  "_SECRET_ACCESS_KEY",
  "_REGION",
] as const;

function prefixOf(row: ManagedServiceRow): string {
  return row.envVarKey ?? "S3";
}

function aadFor(row: ManagedServiceRow): {
  orgId: string;
  serviceId: string;
  environmentId: string;
  key: string;
} {
  return {
    orgId: row.organizationId,
    serviceId: `managed-service:${row.id}`,
    environmentId: row.environmentId,
    key: "secretAccessKey",
  };
}

export const objectStoreHandler: ManagedKindHandler = {
  async apply(row, ctx) {
    const spec = row.spec as ObjectStoreSpec;
    const orgId = ctx.org.id as OrgId;
    const cfCreds = await resolveCloudflareApiCredentials(
      orgId,
      spec.cloudflareCredentialId,
    );
    // The platform account is shared by every workspace, so a chosen name there
    // could be another workspace's bucket.
    if (cfCreds.source === "platform" && spec.bucketName) {
      throw new ConflictError(
        "Choosing a bucket name needs your own Cloudflare credential; leave it empty to get a generated name",
        "object_store.bucket_name_not_allowed",
      );
    }
    const result = await objectStore.provisionObjectStore({
      accountId: cfCreds.accountId,
      apiToken: cfCreds.apiToken,
      bucketWritePermissionGroupId: cfCreds.bucketWritePermissionGroupId,
      orgSlug: ctx.org.slug,
      projectSlug: ctx.project.slug,
      serviceSlug: row.slug,
      bucketName: spec.bucketName,
      region: spec.region,
      tokenLabel: `stackberth-${ctx.org.slug}-${ctx.project.slug}-${row.slug}`,
    });

    const dek = await unwrapOrgDek(orgId);
    const ct = await encryptValue(dek, result.secretAccessKey, aadFor(row));
    const sealedSpec: ObjectStoreSpec = {
      ...spec,
      bucketName: result.bucketName,
      accessKeyId: result.accessKeyId,
      secretAccessKeyCt: ct.toString("base64"),
      endpoint: result.endpoint,
      region: result.region,
      cfApiTokenId: result.apiTokenId,
    };
    await managedServicesRepository.update(row.id, orgId, {
      spec: sealedSpec,
      status: MANAGED_SERVICE_STATUS.HEALTHY,
      statusMessage: null,
    });
    return { injectImmediately: true };
  },

  async composeEnvVars(row) {
    const resolved = await resolveObjectStoreCredentials(row);
    if (!resolved) return null;
    const prefix = prefixOf(row);
    return {
      [`${prefix}_ENDPOINT`]: resolved.endpoint,
      [`${prefix}_BUCKET`]: resolved.bucketName,
      [`${prefix}_ACCESS_KEY_ID`]: resolved.accessKeyId,
      [`${prefix}_SECRET_ACCESS_KEY`]: resolved.secretAccessKey,
      [`${prefix}_REGION`]: resolved.region,
    };
  },

  async getCredentials(row) {
    return resolveObjectStoreCredentials(row);
  },

  envVarKeys(row) {
    const prefix = prefixOf(row);
    return S3_SUFFIXES.map((s) => `${prefix}${s}`);
  },

  // R2 buckets are reachable via their public endpoint already; no
  // cluster-side reach to reconcile. Not in SCOPE_REACH_CAPABLE_KINDS.
  async reconcileScope() {},

  async cleanup(row, ctx) {
    const spec = row.spec as ObjectStoreSpec;
    // Only a completed provision records a token id; before that the bucket name
    // is just what the user asked for and may belong to someone else.
    if (!spec.cfApiTokenId) return;
    const orgId = ctx.org.id as OrgId;
    const cfCreds = await resolveCloudflareApiCredentials(
      orgId,
      spec.cloudflareCredentialId,
    );
    const client = cloudflare.createCloudflareClient(cfCreds.apiToken);

    await cloudflare.revokeAccountToken(client, {
      accountId: cfCreds.accountId,
      tokenId: spec.cfApiTokenId,
    });
    if (spec.bucketName) {
      const result = await cloudflare.deleteR2Bucket(client, {
        accountId: cfCreds.accountId,
        name: spec.bucketName,
      });
      if (result === "not_empty") {
        throw new ConflictError(
          `Bucket ${spec.bucketName} is not empty. Empty it via the S3 API (using the resource's S3_* env vars) before deleting.`,
          "object_store.bucket_not_empty",
        );
      }
    }
  },
};

async function resolveObjectStoreCredentials(
  row: ManagedServiceRow,
): Promise<ObjectStoreCredentials | null> {
  const spec = row.spec as ObjectStoreSpec;
  if (
    !spec.bucketName ||
    !spec.accessKeyId ||
    !spec.secretAccessKeyCt ||
    !spec.endpoint
  ) {
    return null;
  }
  const orgId = row.organizationId as OrgId;
  const dek = await unwrapOrgDek(orgId);
  const secretAccessKey = await decryptValue(
    dek,
    Buffer.from(spec.secretAccessKeyCt, "base64"),
    aadFor(row),
  );
  return {
    kind: MANAGED_CREDENTIAL_KIND.OBJECT_STORE,
    bucketName: spec.bucketName,
    region: spec.region ?? "auto",
    endpoint: spec.endpoint,
    accessKeyId: spec.accessKeyId,
    secretAccessKey,
  };
}
