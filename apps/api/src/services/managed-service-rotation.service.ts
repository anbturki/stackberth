import {
  MANAGED_SERVICE_KIND,
  type OrgId,
  PASSWORD_ROTATION_STATE,
  type PostgresSpec,
  postgresSpecSchema,
  SERVICE_ENV_CHANGE_STRATEGY,
  type ServiceEnvChangeStrategy,
} from "@aliturki/stackberth-common/schemas";
import { generateStrongPassword } from "@aliturki/stackberth-common/utils/password";
import { k8s } from "@aliturki/stackberth-core/clients";
import { postgres } from "@aliturki/stackberth-core/manifest";
import {
  type ManagedServiceRow,
  managedServicesRepository,
  organizationsRepository,
  projectsRepository,
} from "@aliturki/stackberth-db";
import {
  ConflictError,
  errorMessage,
  NotFoundError,
  UnprocessableEntityError,
} from "../lib/errors";
import { sleep } from "../lib/sleep";
import type { ResolvedDeployTarget } from "./deploy-target";
import {
  applyManagedServiceEnvVars,
  listProjectServicesForInjection,
  resolveTargetServiceIds,
} from "./managed-service-env-injector.service";
import { resolveRowDeployTarget } from "./managed-service-handlers/resolve-target";

const POLL_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 1_000;

export type RotatePostgresResult = {
  managedService: ManagedServiceRow;
  rotatedAt: string;
  attachedServices: Array<{
    id: string;
    slug: string;
    action: "redeploy" | "rebuild" | "manual";
  }>;
};

export async function rotatePostgresPassword(
  orgId: OrgId,
  id: string,
): Promise<RotatePostgresResult> {
  const row = await managedServicesRepository.getById(id, orgId);
  if (!row) throw new NotFoundError("Managed service");
  if (row.kind !== MANAGED_SERVICE_KIND.POSTGRES) {
    throw new UnprocessableEntityError(
      `Rotation is only supported for postgres; this service is "${row.kind}"`,
      "managed_service.rotation_unsupported_kind",
    );
  }

  const startedAt = new Date().toISOString();
  const startFrom = (
    state:
      | typeof PASSWORD_ROTATION_STATE.IDLE
      | typeof PASSWORD_ROTATION_STATE.FAILED,
  ) =>
    managedServicesRepository.transitionPasswordRotationState(
      id,
      orgId,
      state,
      {
        state: PASSWORD_ROTATION_STATE.PENDING,
        startedAt,
      },
    );
  const locked =
    (await startFrom(PASSWORD_ROTATION_STATE.IDLE)) ??
    (await startFrom(PASSWORD_ROTATION_STATE.FAILED));
  if (!locked) {
    throw new ConflictError(
      "Password rotation already in progress",
      "managed_service.rotation_in_progress",
    );
  }

  try {
    const { project, target, org, spec } = await loadRotationContext(
      orgId,
      row,
    );

    const newPassword = generateStrongPassword();
    const crName = `${project.slug}-${row.slug}`;
    const databaseName = spec.databaseName ?? row.slug.replace(/-/g, "_");
    const username = spec.username ?? databaseName;
    const credentialsSecretName = `${crName}-credentials`;
    const client = target.client;

    const credentialsSecret = postgres.synthesizePostgresCredentialsSecret({
      managedServiceId: row.id,
      name: credentialsSecretName,
      namespace: target.namespace,
      username,
      password: newPassword,
    });
    const appliedSecret = await k8s.apply(client, credentialsSecret);
    const expectedRv = appliedSecret.metadata?.resourceVersion;

    const clusterCr = postgres.synthesizeCnpgCluster({
      managedServiceId: row.id,
      organizationId: orgId,
      organizationSlug: org.slug,
      projectSlug: project.slug,
      namespace: target.namespace,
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
    await k8s.apply(client, clusterCr);

    const applying =
      await managedServicesRepository.transitionPasswordRotationState(
        id,
        orgId,
        PASSWORD_ROTATION_STATE.PENDING,
        { state: PASSWORD_ROTATION_STATE.APPLYING, startedAt },
      );
    if (!applying) {
      throw new Error("Password rotation lock lost during applying");
    }

    await waitForCnpgPasswordReconcile({
      client,
      namespace: target.namespace,
      clusterName: crName,
      roleName: username,
      expectedResourceVersion: expectedRv,
    });

    const rotatedAt = new Date().toISOString();
    const updatedSpec = { ...spec, lastRotatedAt: rotatedAt };
    const updatedRow = await managedServicesRepository.update(id, orgId, {
      spec: updatedSpec,
    });
    if (!updatedRow) throw new NotFoundError("Managed service");

    const projectServices = await listProjectServicesForInjection(
      row.projectId,
      orgId,
    );
    const targetIds = resolveTargetServiceIds(updatedRow, projectServices);
    await applyManagedServiceEnvVars(updatedRow, targetIds);

    const released =
      await managedServicesRepository.transitionPasswordRotationState(
        id,
        orgId,
        PASSWORD_ROTATION_STATE.APPLYING,
        { state: PASSWORD_ROTATION_STATE.IDLE },
      );
    if (!released) {
      throw new Error("Password rotation lock lost during release");
    }

    const targetSet = new Set(targetIds);
    const attachedServices = projectServices
      .filter((s) => targetSet.has(s.id))
      .map((s) => ({
        id: s.id,
        slug: s.slug,
        action: envChangeActionFromStrategy(
          s.envChangeStrategy as ServiceEnvChangeStrategy,
        ),
      }));

    return { managedService: released, rotatedAt, attachedServices };
  } catch (err) {
    const lastError = errorMessage(err);
    await safeMarkRotationFailed(id, orgId, startedAt, lastError);
    throw err;
  }
}

type RotationContext = {
  row: ManagedServiceRow;
  project: NonNullable<Awaited<ReturnType<typeof projectsRepository.getById>>>;
  target: ResolvedDeployTarget;
  org: NonNullable<Awaited<ReturnType<typeof organizationsRepository.getById>>>;
  spec: PostgresSpec;
};

async function loadRotationContext(
  orgId: OrgId,
  row: ManagedServiceRow,
): Promise<RotationContext> {
  const project = await projectsRepository.getById(row.projectId, orgId);
  if (!project) throw new NotFoundError("Project");
  const target = await resolveRowDeployTarget(row);
  if (!target) throw new NotFoundError("Deploy target");
  const org = await organizationsRepository.getById(orgId);
  if (!org) throw new NotFoundError("Organization");
  const spec = postgresSpecSchema.parse(row.spec);
  return { row, project, target, org, spec };
}

// On error rollback the lock could be held in either pending or applying;
// try both, stop at the first transition that wins, swallow errors since
// we're already in a catch path.
async function safeMarkRotationFailed(
  id: string,
  orgId: OrgId,
  startedAt: string,
  lastError: string,
): Promise<void> {
  for (const expected of [
    PASSWORD_ROTATION_STATE.APPLYING,
    PASSWORD_ROTATION_STATE.PENDING,
  ] as const) {
    const result = await managedServicesRepository
      .transitionPasswordRotationState(id, orgId, expected, {
        state: PASSWORD_ROTATION_STATE.FAILED,
        startedAt,
        lastError,
      })
      .catch(() => null);
    if (result) return;
  }
}

// Poll the CNPG Cluster's managedRolesStatus.passwordStatus until the
// operator records the new Secret resourceVersion against the role
// (proof that ALTER ROLE PASSWORD ran), or cannotReconcile fires.
async function waitForCnpgPasswordReconcile(args: {
  client: k8s.K8sClient;
  namespace: string;
  clusterName: string;
  roleName: string;
  expectedResourceVersion: string | undefined;
}): Promise<void> {
  const { client, namespace, clusterName, roleName, expectedResourceVersion } =
    args;
  if (!expectedResourceVersion) {
    throw new Error("Secret apply returned no resourceVersion; cannot wait");
  }
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const cluster = await k8s.getObject<
      k8s.KubernetesObject & { status?: postgres.CnpgClusterStatus }
    >(client, {
      apiVersion: "postgresql.cnpg.io/v1",
      kind: "Cluster",
      name: clusterName,
      namespace,
    });
    const status = cluster?.status;
    const cannotReconcile = status?.managedRolesStatus?.cannotReconcile;
    const reasons = cannotReconcile?.[roleName];
    if (reasons && reasons.length > 0) {
      throw new Error(
        `CNPG cannotReconcile role "${roleName}": ${reasons.join("; ")}`,
      );
    }
    const liveRv =
      status?.managedRolesStatus?.passwordStatus?.[roleName]?.resourceVersion;
    if (liveRv === expectedResourceVersion) return;
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(
    `Timed out after ${POLL_TIMEOUT_MS}ms waiting for CNPG to reconcile password for role "${roleName}"`,
  );
}

function envChangeActionFromStrategy(
  strategy: ServiceEnvChangeStrategy,
): "redeploy" | "rebuild" | "manual" {
  if (strategy === SERVICE_ENV_CHANGE_STRATEGY.REBUILD) return "rebuild";
  if (strategy === SERVICE_ENV_CHANGE_STRATEGY.MANUAL) return "manual";
  return "redeploy";
}
