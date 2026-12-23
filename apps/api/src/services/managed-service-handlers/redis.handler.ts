import { config } from "@aliturki/stackberth-common/config";
import {
  MANAGED_SERVICE_STATUS,
  type OrgId,
  type RedisSpec,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import { valkey } from "@aliturki/stackberth-core/manifest";
import {
  type ManagedServiceRow,
  managedServicesRepository,
  projectsRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../../lib/errors";
import {
  composeValkeyUrl,
  DEFAULT_VALKEY_PORT,
} from "../../lib/valkey-connection-string";
import { resolveRowDeployTarget } from "./resolve-target";
import { decodeBase64 } from "./secret-data";
import {
  MANAGED_CREDENTIAL_KIND,
  type ManagedKindHandler,
  type ValkeyCredentials,
} from "./types";

function serviceHost(name: string, namespace: string): string {
  return `${name}.${namespace}.svc.cluster.local`;
}

const VALKEY_DEFAULT_RESOURCES: valkey.ManagedValkeyResources = {
  requestsCpu: "50m",
  limitsMemory: "256Mi",
};

let backupCredsWarningLogged = false;

function resolveValkeyBackupCredentials(): valkey.ValkeyBackupCredentials | null {
  const access = config.R2_VALKEY_BACKUPS_ACCESS_KEY_ID;
  const secret = config.R2_VALKEY_BACKUPS_SECRET_ACCESS_KEY;
  const endpoint = config.R2_VALKEY_BACKUPS_ENDPOINT;
  const bucket = config.R2_VALKEY_BACKUPS_BUCKET;
  if (!access || !secret || !endpoint || !bucket) {
    if (!backupCredsWarningLogged) {
      console.warn(
        "[managed-service] Valkey backup R2 creds unset (R2_VALKEY_BACKUPS_*); CronJob synth skipped",
      );
      backupCredsWarningLogged = true;
    }
    return null;
  }
  return {
    accessKeyId: access,
    secretAccessKey: secret,
    endpoint,
    bucket,
  };
}

export const redisHandler: ManagedKindHandler = {
  async apply(row, ctx) {
    const spec = row.spec as RedisSpec;
    const name = `${ctx.project.slug}-${row.slug}`;
    if (!ctx.bootstrap?.valkeyPassword) {
      throw new Error(
        "redis handler.apply requires ctx.bootstrap.valkeyPassword",
      );
    }
    const valkeyInput: valkey.ManagedValkeyInput = {
      managedServiceId: row.id,
      organizationId: ctx.org.id,
      organizationSlug: ctx.org.slug,
      projectSlug: ctx.project.slug,
      namespace: ctx.target.namespace,
      name,
      image: `valkey/valkey:${spec.valkeyVersion}-alpine`,
      storageSize: spec.storageSize,
      resources: VALKEY_DEFAULT_RESOURCES,
      password: ctx.bootstrap.valkeyPassword,
    };
    const secret = valkey.synthesizeValkeySecret(valkeyInput);
    const configMap = valkey.synthesizeValkeyConfigMap(valkeyInput);
    const service = valkey.synthesizeValkeyService(valkeyInput);
    const statefulSet = valkey.synthesizeValkeyStatefulSet(valkeyInput);
    const backupCreds = resolveValkeyBackupCredentials();
    const backupInput: valkey.ValkeyBackupInput | null = backupCreds
      ? {
          managedServiceId: row.id,
          organizationId: ctx.org.id,
          organizationSlug: ctx.org.slug,
          projectSlug: ctx.project.slug,
          slug: row.slug,
          namespace: ctx.target.namespace,
          name,
          schedule: spec.backupSchedule,
          credentials: backupCreds,
        }
      : null;
    const backupSecret = backupInput
      ? valkey.synthesizeValkeyBackupSecret(backupInput)
      : null;
    const backupCronJob = backupInput
      ? valkey.synthesizeValkeyBackupCronJob(backupInput)
      : null;
    void applyManifestsAsync(
      row.id,
      ctx.target.client,
      secret,
      configMap,
      service,
      statefulSet,
      backupSecret,
      backupCronJob,
    );
    return { injectImmediately: false };
  },

  async composeEnvVars(row) {
    if (!row.envVarKey) return null;
    const creds = await resolveValkeyCredentials(row);
    if (creds === null) return null;
    return { [row.envVarKey]: creds.databaseUrl };
  },

  async getCredentials(row) {
    return resolveValkeyCredentials(row);
  },

  envVarKeys(row) {
    return row.envVarKey ? [row.envVarKey] : [];
  },

  // Valkey is in-namespace only by design; not in SCOPE_REACH_CAPABLE_KINDS.
  async reconcileScope() {},

  async cleanup(row, ctx) {
    const name = `${ctx.project.slug}-${row.slug}`;
    const ns = ctx.target.namespace;
    const client = ctx.target.client;

    await k8s.deleteObject(client, {
      apiVersion: "batch/v1",
      kind: "CronJob",
      name: valkey.valkeyBackupCronJobName(name),
      namespace: ns,
    });
    await k8s.deleteObject(client, {
      apiVersion: "apps/v1",
      kind: "StatefulSet",
      name,
      namespace: ns,
    });
    await k8s.deleteObject(client, {
      apiVersion: "v1",
      kind: "Service",
      name,
      namespace: ns,
    });
    await k8s.deleteObject(client, {
      apiVersion: "v1",
      kind: "ConfigMap",
      name: valkey.valkeyConfigMapName(name),
      namespace: ns,
    });
    await k8s.deleteObject(client, {
      apiVersion: "v1",
      kind: "Secret",
      name: valkey.valkeyAuthSecretName(name),
      namespace: ns,
    });
    await k8s.deleteObject(client, {
      apiVersion: "v1",
      kind: "Secret",
      name: valkey.valkeyBackupSecretName(name),
      namespace: ns,
    });
    // StatefulSet PVC deletion is not automatic; explicit cleanup needed.
    await k8s.deleteObject(client, {
      apiVersion: "v1",
      kind: "PersistentVolumeClaim",
      name: `valkey-data-${name}-0`,
      namespace: ns,
    });
  },
};

async function resolveValkeyCredentials(
  row: ManagedServiceRow,
): Promise<ValkeyCredentials | null> {
  const target = await resolveRowDeployTarget(row);
  if (!target) return null;
  const orgId = row.organizationId as OrgId;
  const project = await projectsRepository.getById(row.projectId, orgId);
  if (!project) return null;

  const name = `${project.slug}-${row.slug}`;
  const secretObj = await k8s.getObject(target.client, {
    apiVersion: "v1",
    kind: "Secret",
    name: valkey.valkeyAuthSecretName(name),
    namespace: target.namespace,
  });
  if (!secretObj) return null;
  const data = (secretObj as { data?: Record<string, string> }).data ?? {};
  const password = decodeBase64(data.password);
  if (!password) return null;

  const host = serviceHost(name, target.namespace);
  const databaseUrl = composeValkeyUrl({ password, host });
  return {
    kind: MANAGED_CREDENTIAL_KIND.VALKEY,
    username: "default",
    password,
    host,
    port: DEFAULT_VALKEY_PORT,
    databaseUrl,
  };
}

async function applyManifestsAsync(
  rowId: string,
  client: k8s.K8sClient,
  secret: k8s.KubernetesObject,
  configMap: k8s.KubernetesObject,
  service: k8s.KubernetesObject,
  statefulSet: k8s.KubernetesObject,
  backupSecret: k8s.KubernetesObject | null,
  backupCronJob: k8s.KubernetesObject | null,
): Promise<void> {
  try {
    // Secret + ConfigMap before StatefulSet: pod hangs without them.
    await k8s.apply(client, secret);
    await k8s.apply(client, configMap);
    await k8s.apply(client, service);
    await k8s.apply(client, statefulSet);
    if (backupSecret) await k8s.apply(client, backupSecret);
    if (backupCronJob) await k8s.apply(client, backupCronJob);
    await managedServicesRepository.updateStatus(rowId, {
      status: MANAGED_SERVICE_STATUS.SYNCING,
      statusMessage: null,
    });
  } catch (err: unknown) {
    const reason = errorMessage(err);
    await managedServicesRepository.updateStatus(rowId, {
      status: MANAGED_SERVICE_STATUS.FAILED,
      statusMessage: `valkey apply failed: ${reason}`,
    });
  }
}
