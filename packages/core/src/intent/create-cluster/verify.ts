// Verifies a vCluster is ready to accept workloads. Lighter than apply.ts:
// no side effects, just reads the two Application statuses + the
// registered cluster Secret.
//
// Takes the cluster row's `vclusterName` directly (= helmReleaseName).
// Callers don't have to know the (orgSlug, clusterSlug) split - the names
// are deterministic suffixes of vclusterName.

import { getApplication } from "../../clients/argocd";
import { getObject } from "../../clients/k8s/apply";
import type { K8sClient } from "../../clients/k8s/client";

export type ClusterVerifyResult = {
  ready: boolean;
  vclusterApp: AppStatus;
  vclusterSecurityApp: AppStatus;
  registered: boolean;
  message?: string;
};

type AppStatus = "missing" | "syncing" | "healthy" | "degraded";

export async function verifyCreateCluster(
  hostClient: K8sClient,
  input: { vclusterName: string },
): Promise<ClusterVerifyResult> {
  const [vc, sec, regSecret] = await Promise.all([
    getApplication(hostClient, `${input.vclusterName}-vcluster`),
    getApplication(hostClient, `${input.vclusterName}-vcluster-security`),
    getObject(hostClient, {
      apiVersion: "v1",
      kind: "Secret",
      name: `cluster-${input.vclusterName}`,
      namespace: "argocd",
    }),
  ]);

  const vclusterApp = appStatusOf(vc);
  const vclusterSecurityApp = appStatusOf(sec);
  const registered = regSecret !== null;

  const ready =
    vclusterApp === "healthy" &&
    vclusterSecurityApp === "healthy" &&
    registered;

  return { ready, vclusterApp, vclusterSecurityApp, registered };
}

function appStatusOf(
  app: {
    status?: { sync?: { status?: string }; health?: { status?: string } };
  } | null,
): AppStatus {
  if (!app) return "missing";
  const health = app.status?.health?.status;
  // Health is the real readiness signal. vCluster Helm releases routinely
  // settle on OutOfSync because in-cluster controllers (cert-manager, the
  // vCluster syncer itself) mutate fields ArgoCD then flags as diff. As
  // long as health is Healthy the cluster is usable.
  if (health === "Degraded") return "degraded";
  if (health === "Healthy") return "healthy";
  return "syncing";
}
