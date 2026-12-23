// Valkey 8 (BSD-3 Linux Foundation fork of Redis 7.2.4). Plain-synth path: no operator, no CRD. We own the
// StatefulSet + Service + Secret + ConfigMap + PVC (via volumeClaimTemplates)
// and the password lifecycle.

export type ManagedValkeyResources = {
  requestsCpu: string;
  limitsCpu?: string;
  // Memory request == limit at synth (tenant LimitRange ratio invariant).
  limitsMemory: string;
};

export type ManagedValkeyInput = {
  managedServiceId: string;
  organizationId: string;
  organizationSlug: string;
  projectSlug: string;
  // Host-side namespace per tenant (`<org-slug>-vcluster`).
  namespace: string;
  // Object name. Unique within the namespace; conventionally
  // `${projectSlug}-${slug}` so two projects can each have a "cache".
  name: string;
  // Container image. Pinned per spec; defaults to `valkey/valkey:8-alpine`.
  image: string;
  storageSize: string;
  storageClass?: string;
  resources: ManagedValkeyResources;
  // Pre-resolved by the service layer (BYO or generated) and base64
  // encoded by the Secret synthesizer.
  password: string;
};

export const VALKEY_PORT = 6379;
export const VALKEY_AUTH_SECRET_SUFFIX = "-valkey-auth";
export const VALKEY_CONFIG_SUFFIX = "-valkey-config";
export const VALKEY_DATA_VOLUME = "data";
export const VALKEY_AUTH_VOLUME = "auth";
export const VALKEY_CONFIG_VOLUME = "config";
export const VALKEY_BACKUP_SECRET_SUFFIX = "-backup-r2";
export const VALKEY_BACKUP_CRONJOB_SUFFIX = "-backup";

export type ValkeyBackupCredentials = {
  accessKeyId: string;
  secretAccessKey: string;
  endpoint: string;
  bucket: string;
};

export type ValkeyBackupInput = {
  managedServiceId: string;
  organizationId: string;
  organizationSlug: string;
  projectSlug: string;
  slug: string;
  namespace: string;
  name: string;
  schedule: string;
  credentials: ValkeyBackupCredentials;
};

export type ValkeyStateProjection = {
  status: "syncing" | "healthy";
  message: string | null;
};

// Minimal subset of `apps/v1 StatefulSet` we need for state derivation.
// Avoids pulling V1StatefulSetStatus (whose `replicas` field is
// required by typing but optional in JSON Watch payloads).
export type ValkeyStatefulSetSnapshot = {
  spec?: { replicas?: number };
  status?: { readyReplicas?: number };
};
