// External-cluster registration via labeled Secret. ArgoCD reads these
// from its own namespace.

import type { KubeConfig, KubernetesObject } from "@kubernetes/client-node";
import { apply, deleteObject, getObject } from "../k8s/apply";
import {
  createK8sClient,
  type K8sClient,
  loadKubeconfigFromBearer,
} from "../k8s/client";
import {
  ARGOCD_CLUSTER_SECRET_LABEL,
  ARGOCD_CLUSTER_SECRET_LABEL_VALUE,
  ARGOCD_NAMESPACE,
  type ArgocdClusterSecretInput,
} from "./types";

type ArgocdClusterSecret = KubernetesObject & {
  apiVersion: "v1";
  kind: "Secret";
  type?: string;
  // ArgoCD reads the kubeconfig fields from `data` (base64-encoded) or
  // `stringData` (plaintext, k8s base64s it server-side).
  stringData?: Record<string, string>;
};

export async function upsertClusterSecret(
  client: K8sClient,
  input: ArgocdClusterSecretInput,
): Promise<void> {
  // The config field is JSON, NOT YAML. ArgoCD parses it as
  // ClusterConfig (see argo-cd/util/db/cluster.go).
  const config = JSON.stringify({
    bearerToken: input.bearerToken,
    tlsClientConfig: { caData: input.caData },
  });

  const secret: ArgocdClusterSecret = {
    apiVersion: "v1",
    kind: "Secret",
    metadata: {
      name: input.name,
      namespace: ARGOCD_NAMESPACE,
      labels: {
        [ARGOCD_CLUSTER_SECRET_LABEL]: ARGOCD_CLUSTER_SECRET_LABEL_VALUE,
      },
    },
    type: "Opaque",
    stringData: {
      name: input.clusterName,
      server: input.server,
      config,
    },
  };

  await apply(client, secret);
}

export async function getClusterSecret(
  client: K8sClient,
  name: string,
): Promise<KubernetesObject | null> {
  return getObject(client, {
    apiVersion: "v1",
    kind: "Secret",
    name,
    namespace: ARGOCD_NAMESPACE,
  });
}

export async function deleteClusterSecret(
  client: K8sClient,
  name: string,
): Promise<{ deleted: boolean }> {
  return deleteObject(client, {
    apiVersion: "v1",
    kind: "Secret",
    name,
    namespace: ARGOCD_NAMESPACE,
  });
}

// Read the registered ArgoCD cluster Secret and rebuild a kubeconfig
// for the target cluster (vCluster). Used by callers that need to write
// resources directly into the vCluster without going through an
// Application CR (e.g. tenant runtime env Secret).
//
// Throws if the Secret is missing or malformed. We do NOT silently fall
// back to the host kubeconfig - that would write into the wrong cluster.
//
// Local-dev override: VCLUSTER_DEV_SERVER_OVERRIDE rewrites the server
// URL to a port-forward endpoint reachable from outside the cluster
// (e.g. https://host.docker.internal:8443 when running console in
// docker with `kubectl port-forward svc/<vcluster> 8443:443` on the
// host). Forces skipTLSVerify since the vCluster cert SANs only
// include the in-cluster DNS names. Production console runs in-cluster
// where the original .svc.cluster.local URL resolves natively, so the
// override stays unset there.
export async function loadVclusterKubeconfig(
  host: K8sClient,
  secretName: string,
): Promise<KubeConfig> {
  const obj = await getObject(host, {
    apiVersion: "v1",
    kind: "Secret",
    name: secretName,
    namespace: ARGOCD_NAMESPACE,
  });
  if (!obj) {
    throw new Error(`argocd cluster Secret ${secretName} not found`);
  }
  const sec = obj as { data?: Record<string, string> };
  const data = sec.data ?? {};
  const name = decodeBase64(data.name);
  const server = decodeBase64(data.server);
  const configJson = decodeBase64(data.config);
  if (!name || !server || !configJson) {
    throw new Error(
      `argocd cluster Secret ${secretName} missing name/server/config`,
    );
  }
  const config = JSON.parse(configJson) as {
    bearerToken?: string;
    tlsClientConfig?: { caData?: string };
  };
  if (!config.bearerToken || !config.tlsClientConfig?.caData) {
    throw new Error(
      `argocd cluster Secret ${secretName} config missing bearerToken / caData`,
    );
  }
  const devOverride = process.env.VCLUSTER_DEV_SERVER_OVERRIDE;
  return loadKubeconfigFromBearer({
    clusterName: name,
    server: devOverride || server,
    caData: config.tlsClientConfig.caData,
    bearerToken: config.bearerToken,
    skipTLSVerify: Boolean(devOverride),
  });
}

export async function getVclusterClient(
  host: K8sClient,
  secretName: string,
): Promise<K8sClient> {
  return createK8sClient(await loadVclusterKubeconfig(host, secretName));
}

function decodeBase64(s: string | undefined): string {
  if (!s) return "";
  return Buffer.from(s, "base64").toString("utf-8");
}
