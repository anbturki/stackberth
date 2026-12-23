// Synthesize a CloudNativePG `postgresql.cnpg.io/v1 Cluster` for a
// first-class managed Postgres service. CNPG itself runs on the host
// cluster; we apply this CR to the per-tenant host-side namespace
// (`<org-slug>-vcluster`) where vCluster's syncer mirrors the resulting
// Service back into the tenant vCluster as an ExternalName.

import type { KubernetesObject } from "@kubernetes/client-node";
import { SERVICE_OWNERSHIP_LABEL } from "../managed-kinds";
import { resolveExtensionSQL, resolvePostgresParameters } from "./extensions";
import type { CnpgCluster, ManagedPostgresInput } from "./types";

export type PostgresCredentialsSecretInput = {
  name: string;
  namespace: string;
  username: string;
  password: string;
  managedServiceId: string;
};

// kubernetes.io/basic-auth Secret CNPG reads at bootstrap when
// `bootstrap.initdb.secret.name` is set. CNPG operator-side rule:
// data.username MUST equal `bootstrap.initdb.owner`.
export function synthesizePostgresCredentialsSecret(
  input: PostgresCredentialsSecretInput,
): KubernetesObject {
  return {
    apiVersion: "v1",
    kind: "Secret",
    metadata: {
      name: input.name,
      namespace: input.namespace,
      labels: {
        "app.kubernetes.io/managed-by": "stackberth-console",
        "app.kubernetes.io/component": "postgres",
        [SERVICE_OWNERSHIP_LABEL]: input.managedServiceId,
      },
    },
    type: "kubernetes.io/basic-auth",
    stringData: {
      username: input.username,
      password: input.password,
    },
  } as KubernetesObject;
}

function cnpgLabels(input: ManagedPostgresInput): Record<string, string> {
  return {
    "app.kubernetes.io/name": input.name,
    "app.kubernetes.io/managed-by": "stackberth-console",
    "app.kubernetes.io/component": "postgres",
    [SERVICE_OWNERSHIP_LABEL]: input.managedServiceId,
    "stackberth.dev/org-id": input.organizationId,
    "stackberth.dev/org-slug": input.organizationSlug,
    "stackberth.dev/project-slug": input.projectSlug,
  };
}

export function synthesizeCnpgCluster(
  input: ManagedPostgresInput,
): CnpgCluster {
  const params = resolvePostgresParameters(input.parameters, input.extensions);
  const postInitSQL = resolveExtensionSQL(input.extensions);

  const cluster: CnpgCluster = {
    apiVersion: "postgresql.cnpg.io/v1",
    kind: "Cluster",
    metadata: {
      name: input.name,
      namespace: input.namespace,
      labels: cnpgLabels(input),
    },
    spec: {
      instances: input.instances,
      imageName: `ghcr.io/cloudnative-pg/postgresql:${input.postgresVersion}`,
      bootstrap: {
        initdb: {
          database: input.databaseName,
          owner: input.username,
          secret: { name: input.credentialsSecretName },
        },
      },
      storage: {
        size: input.storageSize,
      },
    },
  };

  if (input.superuserAccess) cluster.spec.enableSuperuserAccess = true;
  if (input.storageClass)
    cluster.spec.storage.storageClass = input.storageClass;
  if (input.walStorageSize) {
    cluster.spec.walStorage = { size: input.walStorageSize };
    if (input.storageClass) {
      cluster.spec.walStorage.storageClass = input.storageClass;
    }
  }
  if (postInitSQL.length > 0) {
    cluster.spec.bootstrap.initdb.postInitApplicationSQL = postInitSQL;
  }

  // Declarative role for the bootstrap owner. CNPG observes drift on
  // the referenced Secret's resourceVersion and re-runs ALTER ROLE,
  // which is the only post-init way to change the owner's password
  // (bootstrap.initdb is one-shot).
  cluster.spec.managed = {
    roles: [
      {
        name: input.username,
        ensure: "present",
        login: true,
        passwordSecret: { name: input.credentialsSecretName },
      },
    ],
  };

  // Memory request == limit: the org namespace's LimitRange enforces
  // maxLimitRequestRatio.memory=1 (overcommit CPU, never memory), so a
  // Burstable-memory pod is rejected at admission. The limit is the ceiling;
  // the request tracks it.
  cluster.spec.resources = {
    requests: {
      cpu: input.resources.requestsCpu,
      memory: input.resources.limitsMemory,
    },
    limits: input.resources.limitsCpu
      ? {
          cpu: input.resources.limitsCpu,
          memory: input.resources.limitsMemory,
        }
      : { memory: input.resources.limitsMemory },
  };

  if (Object.keys(params).length > 0) {
    cluster.spec.postgresql = { parameters: params };
  }

  return cluster;
}

const PG_PORT = 5432;

function exposureLabels(managedServiceId: string): Record<string, string> {
  return {
    "app.kubernetes.io/managed-by": "stackberth-console",
    "app.kubernetes.io/component": "postgres",
    [SERVICE_OWNERSHIP_LABEL]: managedServiceId,
  };
}

export function postgresPublicServiceName(crName: string): string {
  return `${crName}-public`;
}

export function postgresPublicIngressNpName(crName: string): string {
  return `${crName}-public-ingress`;
}

// External endpoint for a public managed Postgres: a LoadBalancer Service over
// the CNPG primary. The cloud/servicelb LB assigns an external IP; the consumer
// connects to it directly (still password + TLS gated).
export function synthesizePostgresPublicService(input: {
  managedServiceId: string;
  crName: string;
  namespace: string;
}): KubernetesObject {
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: {
      name: postgresPublicServiceName(input.crName),
      namespace: input.namespace,
      labels: exposureLabels(input.managedServiceId),
    },
    spec: {
      type: "LoadBalancer",
      selector: {
        "cnpg.io/cluster": input.crName,
        "cnpg.io/instanceRole": "primary",
      },
      ports: [{ port: PG_PORT, targetPort: PG_PORT, protocol: "TCP" }],
    },
  } as KubernetesObject;
}

// Ingress hole for the public endpoint: allow :5432 from anywhere to the CNPG
// instances (an ingress rule with `ports` and no `from` = any source). Needed
// under deny-by-default so external LB traffic reaches the pod regardless of
// the LB implementation's source identity.
export function synthesizePostgresPublicIngressNp(input: {
  managedServiceId: string;
  crName: string;
  namespace: string;
}): KubernetesObject {
  return {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    metadata: {
      name: postgresPublicIngressNpName(input.crName),
      namespace: input.namespace,
      labels: exposureLabels(input.managedServiceId),
    },
    spec: {
      podSelector: { matchLabels: { "cnpg.io/cluster": input.crName } },
      policyTypes: ["Ingress"],
      ingress: [{ ports: [{ protocol: "TCP", port: PG_PORT }] }],
    },
  } as KubernetesObject;
}
