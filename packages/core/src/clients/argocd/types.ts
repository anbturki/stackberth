// Minimal typed shapes for the ArgoCD CRs the console reads + writes.
// Not exhaustive: only the fields the CreateCluster and
// DeployServiceArgoCD intents touch. The CRD allows much more.
//
// See https://argo-cd.readthedocs.io/en/stable/operator-manual/argocd-cm-yaml/
// and the Application schema at
// https://github.com/argoproj/argo-cd/blob/master/manifests/crds/application-crd.yaml

import type { KubernetesObject } from "@kubernetes/client-node";

export const ARGOCD_NAMESPACE = "argocd";
export const APPLICATION_API_VERSION = "argoproj.io/v1alpha1";

export type ApplicationSyncPolicy = {
  automated?: {
    prune?: boolean;
    selfHeal?: boolean;
  };
  syncOptions?: string[];
  retry?: {
    limit?: number;
    backoff?: {
      duration?: string;
      factor?: number;
      maxDuration?: string;
    };
  };
};

export type ApplicationHelmSource = {
  releaseName?: string;
  values?: string;
  valueFiles?: string[];
  parameters?: Array<{ name: string; value: string }>;
};

export type ApplicationSource = {
  repoURL: string;
  chart?: string;
  path?: string;
  targetRevision?: string;
  helm?: ApplicationHelmSource;
  directory?: {
    recurse?: boolean;
    include?: string;
  };
};

export type ApplicationDestination = {
  // Either `server` (URL) or `name` (registered cluster name). Use `name`
  // when targeting a vCluster registered as an external cluster.
  server?: string;
  name?: string;
  namespace: string;
};

export type Application = KubernetesObject & {
  apiVersion: typeof APPLICATION_API_VERSION;
  kind: "Application";
  metadata: {
    name: string;
    namespace?: string;
    finalizers?: string[];
    annotations?: Record<string, string>;
    labels?: Record<string, string>;
  };
  spec: {
    project: string;
    source: ApplicationSource;
    destination: ApplicationDestination;
    syncPolicy?: ApplicationSyncPolicy;
    revisionHistoryLimit?: number;
  };
  status?: {
    sync?: {
      status?: "Synced" | "OutOfSync" | "Unknown";
      revision?: string;
    };
    health?: {
      status?:
        | "Healthy"
        | "Progressing"
        | "Degraded"
        | "Suspended"
        | "Missing"
        | "Unknown";
      message?: string;
    };
    operationState?: {
      phase?: "Running" | "Succeeded" | "Failed" | "Error" | "Terminating";
      message?: string;
      startedAt?: string;
      finishedAt?: string;
    };
    conditions?: Array<{
      type: string;
      message: string;
      status?: string;
      lastTransitionTime?: string;
    }>;
  };
};

// ArgoCD external-cluster registration is a regular Secret with these
// labels + the kubeconfig fields under .data. Schema:
// https://argo-cd.readthedocs.io/en/stable/operator-manual/declarative-setup/#clusters
export const ARGOCD_CLUSTER_SECRET_LABEL = "argocd.argoproj.io/secret-type";
export const ARGOCD_CLUSTER_SECRET_LABEL_VALUE = "cluster";

export type ArgocdClusterSecretInput = {
  name: string;
  // The display name ArgoCD uses to reference this cluster from
  // Applications via destination.name.
  clusterName: string;
  server: string;
  caData: string; // base64-encoded CA cert
  bearerToken: string; // not base64; raw token
};
