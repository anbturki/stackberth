import type { DeployTargetKind } from "@aliturki/stackberth-common/constants";
import type { NetworkScope } from "@aliturki/stackberth-common/schemas";
import type { k8s } from "@aliturki/stackberth-core/clients";
import type { ManagedServiceRow } from "@aliturki/stackberth-db";

// The resolved place a managed service's workloads land, from the deploy-target
// port. `namespace` mode applies into the org-scoped host namespace and the
// consuming app reaches Postgres/Valkey directly in-namespace; the future
// `vcluster` adapter re-adds the ExternalName bridge into per-env namespaces.
export type ApplyTarget = {
  kind: DeployTargetKind;
  client: k8s.K8sClient;
  namespace: string;
};

export type ApplyContext = {
  org: { id: string; slug: string };
  project: { id: string; slug: string };
  target: ApplyTarget;
  environment: { id: string };
  // Bootstrap-only; never persisted on row.spec.
  bootstrap?: {
    postgresPassword?: string;
    valkeyPassword?: string;
  };
};

export type ApplyResult = { injectImmediately: boolean };

// Credential discriminant. Deliberately distinct from MANAGED_SERVICE_KIND:
// the redis service kind resolves valkey credentials.
export const MANAGED_CREDENTIAL_KIND = {
  POSTGRES: "postgres",
  VALKEY: "valkey",
  OBJECT_STORE: "object-store",
} as const;
export type ManagedCredentialKind =
  (typeof MANAGED_CREDENTIAL_KIND)[keyof typeof MANAGED_CREDENTIAL_KIND];

export type PostgresCredentials = {
  kind: typeof MANAGED_CREDENTIAL_KIND.POSTGRES;
  username: string;
  password: string;
  databaseName: string;
  host: string;
  port: number;
  databaseUrl: string;
};

export type ValkeyCredentials = {
  kind: typeof MANAGED_CREDENTIAL_KIND.VALKEY;
  username: "default";
  password: string;
  host: string;
  port: number;
  databaseUrl: string;
};

export type ObjectStoreCredentials = {
  kind: typeof MANAGED_CREDENTIAL_KIND.OBJECT_STORE;
  bucketName: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export type ManagedCredentials =
  PostgresCredentials | ValkeyCredentials | ObjectStoreCredentials;

export type ManagedKindHandler = {
  apply(row: ManagedServiceRow, ctx: ApplyContext): Promise<ApplyResult>;
  composeEnvVars(
    row: ManagedServiceRow,
  ): Promise<Record<string, string> | null>;
  envVarKeys(row: ManagedServiceRow): string[];
  cleanup(row: ManagedServiceRow, ctx: ApplyContext): Promise<void>;
  getCredentials?(row: ManagedServiceRow): Promise<ManagedCredentials | null>;
  // Reconcile network reach (public/project/workspace) against the live
  // cluster. Kinds without an external reach implement a no-op;
  // SCOPE_REACH_CAPABLE_KINDS in @aliturki/stackberth-common gates which kinds accept a
  // scope flip at all.
  reconcileScope(
    row: ManagedServiceRow,
    ctx: ApplyContext,
    scope: NetworkScope,
  ): Promise<void>;
};
