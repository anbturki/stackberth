// CRD type is not in @kubernetes/client-node; minimal shape defined
// inline against https://cloudnative-pg.io/docs/devel/cloudnative-pg.v1/.

export type ManagedPostgresResources = {
  requestsCpu: string;
  limitsCpu?: string;
  // Memory request == limit at synth (tenant LimitRange ratio invariant).
  limitsMemory: string;
};

export type ManagedPostgresInput = {
  managedServiceId: string;
  organizationId: string;
  organizationSlug: string;
  projectSlug: string;
  // Host-side namespace per tenant (`<org-slug>-vcluster`).
  namespace: string;
  // CR name. Unique within the namespace; conventionally
  // `${projectSlug}-${slug}` so two projects can each have a "main".
  name: string;
  // Logical database name (initdb target).
  databaseName: string;
  // Owner role name. CNPG requires `secret.username == owner`.
  username: string;
  // Name of the basic-auth Secret (in `namespace`) the handler writes
  // before the Cluster CR. CNPG reads username + password from it
  // instead of auto-generating `<name>-app`.
  credentialsSecretName: string;
  postgresVersion: number;
  instances: number;
  storageSize: string;
  storageClass?: string;
  walStorageSize?: string;
  resources: ManagedPostgresResources;
  extensions: readonly string[];
  parameters: Record<string, string>;
  superuserAccess: boolean;
};

type K8sResourceList = { cpu?: string; memory: string };

// Shape mirrors api/v1/cluster_types.go PasswordState. Field names track
// the Go json tags exactly: `resourceVersion`, `transactionID`.
export type CnpgPasswordState = {
  resourceVersion?: string;
  transactionID?: number;
};

export type CnpgClusterStatus = {
  // Free-form string from a fixed set of constants in cnpg-operator's
  // api/v1/cluster_types.go. See packages/core/src/manifest/postgres/status.ts.
  phase?: string;
  phaseReason?: string;
  conditions?: Array<{
    type: string;
    status: string;
    reason?: string;
    message?: string;
  }>;
  // Populated when spec.managed.roles is set. Keyed by role name.
  managedRolesStatus?: {
    byStatus?: Record<string, string[]>;
    cannotReconcile?: Record<string, string[]>;
    passwordStatus?: Record<string, CnpgPasswordState>;
  };
};

// One entry in spec.managed.roles[]. Shape per cnpg
// declarative_role_management/ docs and api/v1 RoleConfiguration.
export type CnpgRoleConfiguration = {
  name: string;
  ensure?: "present" | "absent";
  login?: boolean;
  superuser?: boolean;
  createdb?: boolean;
  createrole?: boolean;
  inherit?: boolean;
  replication?: boolean;
  bypassrls?: boolean;
  connectionLimit?: number;
  comment?: string;
  inRoles?: string[];
  passwordSecret?: { name: string };
  disablePassword?: boolean;
  validUntil?: string;
};

export type CnpgCluster = {
  apiVersion: "postgresql.cnpg.io/v1";
  kind: "Cluster";
  metadata: {
    name: string;
    namespace: string;
    labels: Record<string, string>;
    resourceVersion?: string;
  };
  spec: {
    instances: number;
    imageName: string;
    enableSuperuserAccess?: boolean;
    bootstrap: {
      initdb: {
        database: string;
        owner: string;
        secret?: { name: string };
        postInitApplicationSQL?: string[];
      };
    };
    storage: {
      size: string;
      storageClass?: string;
    };
    walStorage?: {
      size: string;
      storageClass?: string;
    };
    resources?: {
      requests: K8sResourceList;
      limits?: K8sResourceList;
    };
    postgresql?: {
      parameters?: Record<string, string>;
    };
    // Declarative role manager. Used to rotate the owner role's password
    // post-init (bootstrap.initdb is one-shot; managed.roles is the
    // rotation-safe surface).
    managed?: {
      roles?: CnpgRoleConfiguration[];
    };
  };
  status?: CnpgClusterStatus;
};
