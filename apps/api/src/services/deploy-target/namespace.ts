import {
  DEFAULT_INGRESS_CLASS,
  DEPLOY_TARGET_KIND,
  SLEEP_SCHEDULE,
  type SleepSchedule,
} from "@aliturki/stackberth-common/constants";
import {
  PRODUCTION_ENV_SLUG,
  PROJECT_NETWORK_POLICY_POSTURE,
  type ResolvedNamespacePlan,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  MANAGED_KINDS,
  NAMESPACE_ORG_LABEL,
  namespaceAllowBaselineNpName,
  namespaceDefaultDenyNpName,
  namespaceManagedControlCnpName,
  SLEEP_INFO_NAME,
  synthesizeNamespace,
  synthesizeNamespaceAllowBaselineNp,
  synthesizeNamespaceDefaultDenyNp,
  synthesizeNamespaceLimitRange,
  synthesizeNamespaceManagedControlCnp,
  synthesizeNamespaceResourceQuota,
  synthesizeSleepInfo,
} from "@aliturki/stackberth-core/manifest";
import {
  type EnvironmentRow,
  hostClustersRepository,
  organizationsRepository,
  type ProjectRow,
} from "@aliturki/stackberth-db";
import { ConflictError, errorMessage, NotFoundError } from "../../lib/errors";
import { getHostClusterRegistry } from "../../lib/host-cluster-registry";
import { resolvePlanCatalog } from "../plan-catalog";
import type {
  DeployTargetAdapter,
  DeployTargetContext,
  ResolvedDeployTarget,
} from "./types";

// Org-scoped namespace in the host cluster. Includes the org so two tenants'
// projects of the same slug never collide in the shared cluster.
export function hostNamespaceFor(
  orgSlug: string,
  projectSlug: string,
  envSlug?: string,
): string {
  const parts =
    envSlug && envSlug !== PRODUCTION_ENV_SLUG
      ? [orgSlug, projectSlug, envSlug]
      : [orgSlug, projectSlug];
  return parts.join("-");
}

// Slugs can combine into a name that already exists ("kube" + "system", or two
// orgs whose joined slugs match), so every use of a namespace checks its owner.
async function assertNamespaceOwned(
  client: k8s.K8sClient,
  namespace: string,
  orgId: string,
): Promise<void> {
  const existing = await k8s.getObject(client, {
    apiVersion: "v1",
    kind: "Namespace",
    name: namespace,
  });
  if (!existing) return;
  if (existing.metadata?.labels?.[NAMESPACE_ORG_LABEL] === orgId) return;
  throw new ConflictError(
    "This project's name is not available on the cluster; use a different project name",
    "deploy_target.namespace_taken",
  );
}

async function ensureScaffold(
  client: k8s.K8sClient,
  namespace: string,
  orgId: string,
  project: ProjectRow,
  env: EnvironmentRow | undefined,
  plan: ResolvedNamespacePlan,
): Promise<void> {
  await k8s.apply(client, synthesizeNamespace(namespace, orgId));
  await k8s.apply(client, synthesizeNamespaceResourceQuota(namespace, plan));
  await k8s.apply(client, synthesizeNamespaceLimitRange(namespace, plan));
  await ensureSleepSchedule(client, namespace, env?.sleepSchedule);

  if (
    project.networkPolicyPosture ===
    PROJECT_NETWORK_POLICY_POSTURE.DENY_BY_DEFAULT
  ) {
    await k8s.apply(client, synthesizeNamespaceDefaultDenyNp(namespace));
    await k8s.apply(
      client,
      synthesizeNamespaceAllowBaselineNp(namespace, orgId),
    );
    // Cilium-native apiserver egress + CNPG-operator ingress, so managed
    // Postgres/Valkey can reconcile under deny-by-default.
    await k8s.apply(client, synthesizeNamespaceManagedControlCnp(namespace));
    return;
  }
  for (const name of [
    namespaceDefaultDenyNpName(namespace),
    namespaceAllowBaselineNpName(namespace),
  ]) {
    await k8s.deleteObject(client, {
      ...MANAGED_KINDS.networkPolicy,
      name,
      namespace,
    });
  }
  await k8s.deleteObject(client, {
    ...MANAGED_KINDS.ciliumNetworkPolicy,
    name: namespaceManagedControlCnpName(namespace),
    namespace,
  });
}

// Apply (or prune) the namespace's SleepInfo to match the environment's sleep
// schedule. Production is never scheduled (its schedule is forced "off"), so it
// always takes the prune path. Best-effort: the SleepInfo CRD only exists when
// the kube-green addon is installed on the host cluster; without it the apply
// (or a delete against a missing CRD) throws, and a scheduled-sleep setting
// must not break the deploy. It converges on the next deploy once the addon is
// present.
async function ensureSleepSchedule(
  client: k8s.K8sClient,
  namespace: string,
  schedule: SleepSchedule = SLEEP_SCHEDULE.off,
): Promise<void> {
  const sleepInfo = synthesizeSleepInfo(namespace, schedule);
  try {
    if (sleepInfo) {
      await k8s.apply(client, sleepInfo);
    } else {
      await k8s.deleteObject(client, {
        ...MANAGED_KINDS.sleepInfo,
        name: SLEEP_INFO_NAME,
        namespace,
      });
    }
  } catch (err) {
    console.warn(
      "[deploy-target] sleep schedule reconcile skipped (kube-green addon may be missing)",
      { namespace, schedule },
      errorMessage(err),
    );
  }
}

export const namespaceDeployTarget: DeployTargetAdapter = {
  async resolve(ctx: DeployTargetContext): Promise<ResolvedDeployTarget> {
    const org = await organizationsRepository.getById(ctx.orgId);
    if (!org) throw new NotFoundError("Organization");

    const hostCluster = await hostClustersRepository.getActiveByTenant(
      org.tenantId,
    );
    if (!hostCluster) {
      throw new ConflictError(
        "No active host cluster for this tenant; bootstrap one before deploying",
        "host_cluster.none_active",
      );
    }

    const client = await getHostClusterRegistry().get(hostCluster.id);
    const namespace = hostNamespaceFor(
      org.slug,
      ctx.project.slug,
      ctx.env?.slug,
    );
    await assertNamespaceOwned(client, namespace, org.id);
    const plan = resolvePlanCatalog({ hostCluster });

    return {
      kind: DEPLOY_TARGET_KIND.namespace,
      client,
      namespace,
      ingressClassName: DEFAULT_INGRESS_CLASS,
      ensureScaffold: () =>
        ensureScaffold(client, namespace, org.id, ctx.project, ctx.env, plan),
    };
  },
};
