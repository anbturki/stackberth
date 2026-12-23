// Computes the desired resource set for a new tenant vCluster. Pure: takes
// the deterministic inputs (orgSlug + clusterSlug + tier + overrides) and
// emits k8s objects. apply.ts is the only file that talks to a cluster.

import {
  CLUSTER_TIER,
  type ClusterTier,
  type ResourceOverrides,
  TIER_SPECS,
} from "@aliturki/stackberth-common/schemas";
import type { Application } from "../../clients/argocd/types";
import {
  argocdClusterName,
  helmReleaseName,
  hostNamespace,
  vclusterApplicationName,
  vclusterSecurityApplicationName,
} from "./naming";

export type CreateClusterPlanInput = {
  orgSlug: string;
  clusterSlug: string;
  tier: ClusterTier;
  resourceOverrides?: ResourceOverrides | null;
};

export type CreateClusterPlan = {
  hostNamespace: string;
  vclusterName: string;
  argocdClusterName: string;
  // ArgoCD Application that installs the vcluster Helm chart from
  // charts.loft.sh into <hostNamespace> on the host K3s.
  vclusterApplication: Application;
  // ArgoCD Application that syncs the in-vCluster security templates
  // (PSS labels + ResourceQuota + LimitRange) for the cluster's tier.
  vclusterSecurityApplication: Application;
};

type ControlPlaneSpec = {
  cpuRequest: string;
  memoryRequest: string;
  memoryLimit: string;
};

// Merge tier defaults (from TIER_SPECS in @aliturki/stackberth-common) with the
// per-cluster override. Throws for dedicated until the host-K3s provisioner
// lands in a later Stream-A phase.
function resolveControlPlane(
  tier: ClusterTier,
  overrides: ResourceOverrides | null | undefined,
): ControlPlaneSpec {
  const spec = TIER_SPECS[tier];
  if (!spec) {
    throw new Error(
      `tier ${tier} is not yet provisionable; use hobby or pro for now`,
    );
  }
  const cp = overrides?.controlPlane;
  return {
    cpuRequest: cp?.cpuRequest ?? spec.controlPlane.cpuRequest,
    memoryRequest: cp?.memoryRequest ?? spec.controlPlane.memoryRequest,
    memoryLimit: cp?.memoryLimit ?? spec.controlPlane.memoryLimit,
  };
}

// vCluster Helm values for tenant clusters. Sized per tier. Distro is k8s (the only
// non-deprecated option as of v0.34).
//
// fromHost.secrets is intentionally empty here: tenants that need host
// CNPG Secrets get them wired by per-service deploys, not the cluster
// provisioning intent.
function vclusterHelmValues(
  release: string,
  ns: string,
  cp: ControlPlaneSpec,
): string {
  return `controlPlane:
  distro:
    k8s:
      enabled: true
  proxy:
    extraSANs:
      - ${release}.${ns}.svc
      - ${release}.${ns}.svc.cluster.local
  statefulSet:
    persistence:
      volumeClaim:
        # Single-replica SC: vCluster control plane data is rebuildable from ArgoCD.
        storageClass: longhorn-vcluster-1replica
    resources:
      requests:
        cpu: ${cp.cpuRequest}
        memory: ${cp.memoryRequest}
      limits:
        memory: ${cp.memoryLimit}

sync:
  toHost:
    ingresses:
      enabled: true
    networkPolicies:
      enabled: true

networking:
  advanced:
    fallbackHostCluster: true

exportKubeConfig:
  server: "https://${release}.${ns}.svc.cluster.local:443"
  serviceAccount:
    name: argocd-${release}
    clusterRole: cluster-admin
`;
}

function tenantTemplatesRepoUrl(): string {
  const url = process.env.VCLUSTER_TEMPLATES_REPO_URL;
  if (!url) {
    throw new Error(
      "VCLUSTER_TEMPLATES_REPO_URL is required to create a virtual cluster",
    );
  }
  return url;
}

const TENANT_TEMPLATES_BASE = "kubernetes/manifests/tenant-templates";

function tenantTemplatesPath(tier: ClusterTier): string {
  return `${TENANT_TEMPLATES_BASE}/${tier}`;
}

export function planCreateCluster(
  input: CreateClusterPlanInput,
): CreateClusterPlan {
  if (input.tier === CLUSTER_TIER.DEDICATED) {
    throw new Error(
      "dedicated tier is not yet supported; use hobby or pro for now",
    );
  }
  const ns = hostNamespace(input.orgSlug, input.clusterSlug);
  const release = helmReleaseName(input.orgSlug, input.clusterSlug);
  const argoName = argocdClusterName(input.orgSlug, input.clusterSlug);
  const controlPlane = resolveControlPlane(input.tier, input.resourceOverrides);

  const vclusterApplication: Application = {
    apiVersion: "argoproj.io/v1alpha1",
    kind: "Application",
    metadata: {
      name: vclusterApplicationName(input.orgSlug, input.clusterSlug),
      finalizers: ["resources-finalizer.argocd.argoproj.io"],
      annotations: { "argocd.argoproj.io/sync-wave": "0" },
      labels: {
        "stackberth.dev/org": input.orgSlug,
        "stackberth.dev/cluster": input.clusterSlug,
        "stackberth.dev/tier": input.tier,
      },
    },
    spec: {
      project: "prod",
      source: {
        repoURL: "https://charts.loft.sh",
        chart: "vcluster",
        targetRevision: "0.34.0",
        helm: {
          releaseName: release,
          values: vclusterHelmValues(release, ns, controlPlane),
        },
      },
      destination: { server: "https://kubernetes.default.svc", namespace: ns },
      syncPolicy: {
        automated: { prune: true, selfHeal: true },
        syncOptions: [
          "CreateNamespace=true",
          "ServerSideApply=true",
          "ServerSideDiff=true",
        ],
      },
      revisionHistoryLimit: 5,
    },
  };

  // In-vCluster security templates. destination.name targets the
  // ArgoCD-registered tenant vCluster (registered by apply.ts after the
  // vcluster Helm release is up). source.path picks the tier's dir.
  const vclusterSecurityApplication: Application = {
    apiVersion: "argoproj.io/v1alpha1",
    kind: "Application",
    metadata: {
      name: vclusterSecurityApplicationName(input.orgSlug, input.clusterSlug),
      finalizers: ["resources-finalizer.argocd.argoproj.io"],
      annotations: { "argocd.argoproj.io/sync-wave": "2" },
      labels: {
        "stackberth.dev/org": input.orgSlug,
        "stackberth.dev/cluster": input.clusterSlug,
        "stackberth.dev/tier": input.tier,
      },
    },
    spec: {
      project: "prod",
      source: {
        repoURL: tenantTemplatesRepoUrl(),
        path: tenantTemplatesPath(input.tier),
        targetRevision: "main",
        directory: { recurse: false, include: "*.yaml" },
      },
      destination: { name: argoName, namespace: "default" },
      syncPolicy: {
        automated: { prune: true, selfHeal: true },
        syncOptions: ["ServerSideApply=true", "ServerSideDiff=true"],
      },
      revisionHistoryLimit: 5,
    },
  };

  return {
    hostNamespace: ns,
    vclusterName: release,
    argocdClusterName: argoName,
    vclusterApplication,
    vclusterSecurityApplication,
  };
}
