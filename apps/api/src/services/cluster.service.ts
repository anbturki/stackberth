import {
  CLUSTER_KIND,
  CLUSTER_STATUS,
  CLUSTER_TIER,
  type ClusterTier,
  type CreateClusterInput,
  clusterTierSchema,
  type OrgId,
  type ResourceOverrides,
} from "@aliturki/stackberth-common/schemas";
import { argocd, k8s, longhorn } from "@aliturki/stackberth-core/clients";
import { createCluster } from "@aliturki/stackberth-core/intent";
import {
  type ClusterRow,
  clustersRepository,
  organizationsRepository,
} from "@aliturki/stackberth-db";
import { verifyToPatch } from "../lib/cluster-status";
import {
  BadRequestError,
  ConflictError,
  errorMessage,
  InternalError,
  NotFoundError,
} from "../lib/errors";
import { getHostClient } from "../lib/host-client";
import { isVerifyTimeout, raceVerifyTimeout } from "../lib/host-verify-timeout";
import { updateClusterStatusAndPublish } from "./cluster-events.service";

function tierFromRow(row: ClusterRow): ClusterTier {
  return clusterTierSchema.parse(row.tier);
}

async function orgSlugFor(organizationId: OrgId): Promise<string> {
  const org = await organizationsRepository.getById(organizationId);
  if (!org) throw new InternalError("active org not found");
  return org.slug;
}

function reapplyInBackground(
  row: ClusterRow,
  orgSlug: string,
  tier: ClusterTier,
  overrides: ResourceOverrides | null,
): void {
  const plan = createCluster.planCreateCluster({
    orgSlug,
    clusterSlug: row.slug,
    tier,
    resourceOverrides: overrides,
  });
  createCluster
    .applyCreateCluster(getHostClient(), plan, {
      orgSlug,
      clusterSlug: row.slug,
    })
    .catch((err: unknown) =>
      updateClusterStatusAndPublish(row.organizationId, row.id, {
        statusMessage: errorMessage(err),
      }),
    );
}

async function refreshClusterStatus(
  orgId: OrgId,
  id: string,
  orgSlug: string,
): Promise<ClusterRow | null> {
  const row = await clustersRepository.getById(id, orgId);
  if (!row) return null;

  const client = getHostClient();
  const verifyResult = await raceVerifyTimeout(
    createCluster.verifyCreateCluster(client, {
      vclusterName: row.vclusterName,
    }),
  );
  if (isVerifyTimeout(verifyResult)) return row;
  let verify = verifyResult;

  const partial =
    !verify.ready &&
    verify.vclusterApp !== "missing" &&
    (!verify.registered || verify.vclusterSecurityApp === "missing");
  if (partial) {
    await resumePartialApply(row, orgSlug);
    const reverify = await raceVerifyTimeout(
      createCluster.verifyCreateCluster(client, {
        vclusterName: row.vclusterName,
      }),
    );
    if (isVerifyTimeout(reverify)) return row;
    verify = reverify;
  }

  // Name is deterministic; the Secret already exists from the registration step.
  const patch = verifyToPatch(verify, row);
  if (verify.ready && !row.kubeconfigSecretRef && !patch.kubeconfigSecretRef) {
    patch.kubeconfigSecretRef = createCluster.argocdClusterSecretName(
      orgSlug,
      row.slug,
    );
  }
  const updated = await updateClusterStatusAndPublish(orgId, id, patch);
  return updated ?? row;
}

async function resumePartialApply(
  row: ClusterRow,
  orgSlug: string,
): Promise<void> {
  const plan = createCluster.planCreateCluster({
    orgSlug,
    clusterSlug: row.slug,
    tier: tierFromRow(row),
    resourceOverrides: row.resourceOverrides,
  });
  const result = await createCluster
    .applyCreateCluster(
      getHostClient(),
      plan,
      { orgSlug, clusterSlug: row.slug },
      { waitForKubeconfigMs: 3_000 },
    )
    .catch(() => null);
  if (result?.kubeconfigSecretRef && !row.kubeconfigSecretRef) {
    await updateClusterStatusAndPublish(row.organizationId as OrgId, row.id, {
      kubeconfigSecretRef: result.kubeconfigSecretRef,
    });
  }
}

export const clusterService = {
  async create(orgId: OrgId, input: CreateClusterInput) {
    const orgSlug = await orgSlugFor(orgId);
    const hostNamespace = createCluster.hostNamespace(orgSlug, input.slug);
    const taken = await k8s.getObject(getHostClient(), {
      apiVersion: "v1",
      kind: "Namespace",
      name: hostNamespace,
    });
    if (taken) {
      throw new ConflictError(
        "This cluster name is not available; use a different name",
        "cluster.namespace_taken",
      );
    }

    const row = await clustersRepository.create({
      organizationId: orgId,
      slug: input.slug,
      displayName: input.displayName,
      kind: CLUSTER_KIND.VCLUSTER,
      tier: input.tier,
      resourceOverrides: null,
      hostNamespace,
      vclusterName: createCluster.helmReleaseName(orgSlug, input.slug),
      ingressClassName: input.ingressClassName,
      status: CLUSTER_STATUS.PROVISIONING,
      statusMessage: null,
      kubeconfigSecretRef: null,
      securityTemplateRevision: null,
    });

    const plan = createCluster.planCreateCluster({
      orgSlug,
      clusterSlug: input.slug,
      tier: input.tier,
      resourceOverrides: null,
    });
    createCluster
      .applyCreateCluster(getHostClient(), plan, {
        orgSlug,
        clusterSlug: input.slug,
      })
      .then((result) =>
        updateClusterStatusAndPublish(orgId, row.id, {
          kubeconfigSecretRef: result.kubeconfigSecretRef,
          statusMessage: result.message,
          ...(result.status === CLUSTER_STATUS.READY
            ? { readyAt: new Date() }
            : {}),
        }),
      )
      .catch((err: unknown) =>
        updateClusterStatusAndPublish(orgId, row.id, {
          status: CLUSTER_STATUS.FAILED,
          statusMessage: errorMessage(err),
        }),
      );

    return row;
  },

  list(orgId: OrgId) {
    return clustersRepository.listByOrg(orgId);
  },

  async getWithRefreshedStatus(orgId: OrgId, id: string) {
    const orgSlug = await orgSlugFor(orgId);
    return refreshClusterStatus(orgId, id, orgSlug);
  },

  async changeTier(orgId: OrgId, id: string, next: ClusterTier) {
    if (next === CLUSTER_TIER.DEDICATED) {
      throw new BadRequestError(
        "dedicated tier is not yet supported; pick hobby or pro",
      );
    }
    const row = await clustersRepository.getById(id, orgId);
    if (!row) throw new NotFoundError("Cluster");
    if (row.tier === next) return row;

    const updated = await clustersRepository.updateTier(id, orgId, next);
    if (!updated) throw new NotFoundError("Cluster");

    const orgSlug = await orgSlugFor(orgId);
    reapplyInBackground(updated, orgSlug, next, updated.resourceOverrides);
    return updated;
  },

  async setResourceOverrides(id: string, overrides: ResourceOverrides | null) {
    const updated = await clustersRepository.updateResourceOverrides(
      id,
      overrides,
    );
    if (!updated) throw new NotFoundError("Cluster");
    const orgSlug = await orgSlugFor(updated.organizationId);
    reapplyInBackground(updated, orgSlug, tierFromRow(updated), overrides);
    return updated;
  },

  listAll() {
    return clustersRepository.listAll();
  },

  async remove(orgId: OrgId, id: string) {
    const row = await clustersRepository.getById(id, orgId);
    if (!row) return;
    const client = getHostClient();

    await Promise.all([
      argocd.deleteApplication(client, `${row.vclusterName}-vcluster`),
      argocd.deleteApplication(client, `${row.vclusterName}-vcluster-security`),
      argocd.deleteClusterSecret(client, `cluster-${row.vclusterName}`),
    ]).catch((err: unknown) =>
      console.error("[cluster.remove] argocd cleanup failed", err),
    );

    // Without Retain -> Delete flip, PVs survive namespace deletion and silently hold Longhorn budget.
    await flipHostPVsToDelete(client, row.hostNamespace);

    await k8s
      .deleteObject(client, {
        apiVersion: "v1",
        kind: "Namespace",
        name: row.hostNamespace,
      })
      .catch((err: unknown) =>
        console.error(
          "[cluster.remove] namespace delete failed",
          row.hostNamespace,
          err,
        ),
      );

    // Faulted Longhorn volumes have finalizers blocking normal deletion.
    await purgeLeftoverLonghornVolumes(client, row.hostNamespace);

    await clustersRepository.deleteById(row.id, orgId);
  },
};

async function flipHostPVsToDelete(
  client: k8s.K8sClient,
  hostNamespace: string,
): Promise<void> {
  try {
    const pvs = await k8s.listPersistentVolumes(client);
    const targets = pvs.filter(
      (pv) =>
        pv.spec?.claimRef?.namespace === hostNamespace &&
        pv.spec?.persistentVolumeReclaimPolicy === "Retain",
    );
    await Promise.all(
      targets.map((pv) =>
        pv.metadata?.name
          ? k8s
              .patchReclaimPolicy(client, pv.metadata.name, "Delete")
              .catch((err) =>
                console.error(
                  "[cluster.remove] flip PV reclaim failed",
                  pv.metadata?.name,
                  err,
                ),
              )
          : null,
      ),
    );
  } catch (err) {
    console.error("[cluster.remove] listPersistentVolumes failed", err);
  }
}

async function purgeLeftoverLonghornVolumes(
  client: k8s.K8sClient,
  hostNamespace: string,
): Promise<void> {
  try {
    const vols = await longhorn.listVolumesByNamespace(client, hostNamespace);
    await Promise.all(
      vols.map((v) =>
        v.metadata?.name
          ? longhorn
              .forceDeleteVolume(client, v.metadata.name)
              .catch((err) =>
                console.error(
                  "[cluster.remove] force-delete longhorn volume failed",
                  v.metadata?.name,
                  err,
                ),
              )
          : null,
      ),
    );
  } catch (err) {
    console.error("[cluster.remove] listVolumesByNamespace failed", err);
  }
}
