import {
  MANAGED_SERVICE_STATUS,
  NETWORK_SCOPES,
  type NetworkScope,
  networkScopeSchema,
  type OrgId,
  type PostgresSpec,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  postgres,
  synthesizeWorkspaceReachNp,
  workspaceReachNpName,
} from "@aliturki/stackberth-core/manifest";
import {
  type ManagedServiceRow,
  managedServicesRepository,
  projectsRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../../lib/errors";
import {
  composePostgresDatabaseUrl,
  DEFAULT_PG_PORT,
} from "../../lib/postgres-connection-string";
import { resolveRowDeployTarget } from "./resolve-target";
import { decodeBase64 } from "./secret-data";
import {
  MANAGED_CREDENTIAL_KIND,
  type ManagedKindHandler,
  type PostgresCredentials,
} from "./types";

function crNameFor(projectSlug: string, slug: string): string {
  return `${projectSlug}-${slug}`;
}

// CNPG publishes a read-write Service named `<cluster>-rw`. Env-scoped
// namespaces differ per environment, so the FQDN keeps the connection valid
// even when the consuming service sits in a sibling namespace.
function readWriteHost(crName: string, namespace: string): string {
  return `${crName}-rw.${namespace}.svc.cluster.local`;
}

export const postgresHandler: ManagedKindHandler = {
  async apply(row, ctx) {
    const spec = row.spec as PostgresSpec;
    const crName = crNameFor(ctx.project.slug, row.slug);
    const databaseName = spec.databaseName ?? row.slug.replace(/-/g, "_");
    const username = spec.username ?? databaseName;
    const credentialsSecretName = `${crName}-credentials`;
    const cr = postgres.synthesizeCnpgCluster({
      managedServiceId: row.id,
      organizationId: ctx.org.id,
      organizationSlug: ctx.org.slug,
      projectSlug: ctx.project.slug,
      namespace: ctx.target.namespace,
      name: crName,
      databaseName,
      username,
      credentialsSecretName,
      postgresVersion: spec.postgresVersion,
      instances: spec.instances,
      storageSize: spec.storageSize,
      walStorageSize: spec.walStorageSize,
      resources: spec.resources,
      extensions: spec.extensions,
      parameters: spec.parameters,
      superuserAccess: spec.superuserAccess,
    });
    const credentialsSecret = ctx.bootstrap?.postgresPassword
      ? postgres.synthesizePostgresCredentialsSecret({
          managedServiceId: row.id,
          name: credentialsSecretName,
          namespace: ctx.target.namespace,
          username,
          password: ctx.bootstrap.postgresPassword,
        })
      : null;
    const scope = networkScopeSchema.parse(row.networkScope);
    const exposure = reachManifests(
      scope,
      row.id,
      crName,
      ctx.target.namespace,
      ctx.org.id,
    );
    void applyManifestsAsync(
      row.id,
      ctx.target.client,
      cr,
      credentialsSecret,
      exposure,
    );
    return { injectImmediately: false };
  },

  async composeEnvVars(row) {
    if (!row.envVarKey) return null;
    const creds = await resolvePostgresCredentials(row);
    if (creds === null) return null;
    return { [row.envVarKey]: creds.databaseUrl };
  },

  async getCredentials(row) {
    return resolvePostgresCredentials(row);
  },

  async reconcileScope(row, ctx, scope) {
    const crName = crNameFor(ctx.project.slug, row.slug);
    // Apply the objects for the target scope, then prune the objects the other
    // scopes own, so a scope change closes the reach it no longer wants.
    for (const obj of reachManifests(
      scope,
      row.id,
      crName,
      ctx.target.namespace,
      ctx.org.id,
    )) {
      await k8s.apply(ctx.target.client, obj);
    }
    if (scope !== NETWORK_SCOPES.PUBLIC) {
      await removePublicExposure(
        ctx.target.client,
        crName,
        ctx.target.namespace,
      );
    }
    if (scope !== NETWORK_SCOPES.WORKSPACE) {
      await removeWorkspaceReach(
        ctx.target.client,
        crName,
        ctx.target.namespace,
      );
    }
  },

  envVarKeys(row) {
    return row.envVarKey ? [row.envVarKey] : [];
  },

  async cleanup(row, ctx) {
    const crName = crNameFor(ctx.project.slug, row.slug);
    await k8s.deleteObject(ctx.target.client, {
      apiVersion: "postgresql.cnpg.io/v1",
      kind: "Cluster",
      name: crName,
      namespace: ctx.target.namespace,
    });
    await k8s.deleteObject(ctx.target.client, {
      apiVersion: "v1",
      kind: "Secret",
      name: `${crName}-credentials`,
      namespace: ctx.target.namespace,
    });
    // Reach objects (harmless no-op when the scope owned neither).
    await removePublicExposure(ctx.target.client, crName, ctx.target.namespace);
    await removeWorkspaceReach(ctx.target.client, crName, ctx.target.namespace);
  },
};

// Objects the given reach scope owns. public -> external LoadBalancer + open
// ingress; workspace -> a reach NP allowing same-org namespaces to the CNPG
// pods; project -> nothing (in-namespace ClusterIP only).
function reachManifests(
  scope: NetworkScope,
  managedServiceId: string,
  crName: string,
  namespace: string,
  orgId: string,
): k8s.KubernetesObject[] {
  if (scope === NETWORK_SCOPES.PUBLIC) {
    return [
      postgres.synthesizePostgresPublicIngressNp({
        managedServiceId,
        crName,
        namespace,
      }),
      postgres.synthesizePostgresPublicService({
        managedServiceId,
        crName,
        namespace,
      }),
    ];
  }
  if (scope === NETWORK_SCOPES.WORKSPACE) {
    return [
      synthesizeWorkspaceReachNp({
        namespace,
        name: workspaceReachNpName(crName),
        podSelector: { "cnpg.io/cluster": crName },
        orgId,
      }),
    ];
  }
  return [];
}

async function removeWorkspaceReach(
  client: k8s.K8sClient,
  crName: string,
  namespace: string,
): Promise<void> {
  await k8s.deleteObject(client, {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    name: workspaceReachNpName(crName),
    namespace,
  });
}

async function removePublicExposure(
  client: k8s.K8sClient,
  crName: string,
  namespace: string,
): Promise<void> {
  await k8s.deleteObject(client, {
    apiVersion: "v1",
    kind: "Service",
    name: postgres.postgresPublicServiceName(crName),
    namespace,
  });
  await k8s.deleteObject(client, {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    name: postgres.postgresPublicIngressNpName(crName),
    namespace,
  });
}

async function resolvePostgresCredentials(
  row: ManagedServiceRow,
): Promise<PostgresCredentials | null> {
  const target = await resolveRowDeployTarget(row);
  if (!target) return null;
  const project = await projectsRepository.getById(
    row.projectId,
    row.organizationId as OrgId,
  );
  if (!project) return null;

  const spec = row.spec as PostgresSpec;
  const crName = crNameFor(project.slug, row.slug);
  const databaseName = spec.databaseName ?? row.slug.replace(/-/g, "_");
  const secretObj = await k8s.getObject(target.client, {
    apiVersion: "v1",
    kind: "Secret",
    name: `${crName}-credentials`,
    namespace: target.namespace,
  });
  if (!secretObj) return null;
  const data = (secretObj as { data?: Record<string, string> }).data ?? {};
  const username = decodeBase64(data.username);
  const password = decodeBase64(data.password);
  if (!username || !password) return null;

  const host =
    networkScopeSchema.parse(row.networkScope) === NETWORK_SCOPES.PUBLIC
      ? await resolvePublicHost(target.client, crName, target.namespace)
      : readWriteHost(crName, target.namespace);
  // Public endpoint provisioned but the LB has no address yet: creds aren't
  // usable until it does, so surface null rather than an in-cluster FQDN.
  if (!host) return null;
  const databaseUrl = composePostgresDatabaseUrl({
    username,
    password,
    host,
    databaseName,
  });
  return {
    kind: MANAGED_CREDENTIAL_KIND.POSTGRES,
    username,
    password,
    databaseName,
    host,
    port: DEFAULT_PG_PORT,
    databaseUrl,
  };
}

// External address of the public LoadBalancer, once the LB controller assigns
// one. IP or hostname per the cloud/servicelb implementation.
async function resolvePublicHost(
  client: k8s.K8sClient,
  crName: string,
  namespace: string,
): Promise<string | null> {
  const svc = await k8s.getObject(client, {
    apiVersion: "v1",
    kind: "Service",
    name: postgres.postgresPublicServiceName(crName),
    namespace,
  });
  const ingress = (
    svc as {
      status?: {
        loadBalancer?: { ingress?: { ip?: string; hostname?: string }[] };
      };
    }
  )?.status?.loadBalancer?.ingress?.[0];
  return ingress?.ip ?? ingress?.hostname ?? null;
}

async function applyManifestsAsync(
  rowId: string,
  client: k8s.K8sClient,
  cr: k8s.KubernetesObject,
  credentialsSecret: k8s.KubernetesObject | null,
  exposure: k8s.KubernetesObject[],
): Promise<void> {
  try {
    // Secret before CR: CNPG resolves the basic-auth ref on first reconcile.
    if (credentialsSecret) {
      await k8s.apply(client, credentialsSecret);
    }
    await k8s.apply(client, cr);
    for (const obj of exposure) await k8s.apply(client, obj);
    await managedServicesRepository.updateStatus(rowId, {
      status: MANAGED_SERVICE_STATUS.SYNCING,
      statusMessage: null,
    });
  } catch (err: unknown) {
    const reason = errorMessage(err);
    await managedServicesRepository.updateStatus(rowId, {
      status: MANAGED_SERVICE_STATUS.FAILED,
      statusMessage: `postgres apply failed: ${reason}`,
    });
  }
}
