export type ObjectStoreProvisionInput = {
  accountId: string;
  apiToken: string;
  // CF permission_group id for "Workers R2 Storage Bucket Item Write".
  // Obtain via GET /accounts/{id}/api_tokens/permission_groups; pin in
  // CF_R2_BUCKET_WRITE_PERMISSION_GROUP_ID.
  bucketWritePermissionGroupId: string;
  orgSlug: string;
  projectSlug: string;
  serviceSlug: string;
  bucketName?: string;
  region?: string;
  // Display label for the issued CF API token. Surfaces in CF dashboard.
  tokenLabel: string;
};

export type ObjectStoreProvisionResult = {
  bucketName: string;
  accessKeyId: string;
  // Returned ONCE. The caller must encrypt + persist (or re-issue later).
  secretAccessKey: string;
  endpoint: string;
  region: string;
  apiTokenId: string;
};
