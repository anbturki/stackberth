// Kubeconfig parser + typed API client factory. The kubeconfig itself comes
// from one of three sources:
//   1. mounted file (STACKBERTH_HOST_KUBECONFIG_PATH) - wired up
//      via a host-side Job that materialises the SA token + CA into a
//      YAML kubeconfig, then the vCluster syncs the Secret into default ns.
//   2. ProviderCredential payload (kind: "kubeconfig") - future, for BYO
//      clusters later.
//   3. K8S_KUBECONFIG_BASE64 env - dev/test only.

import { readFileSync } from "node:fs";
import {
  AppsV1Api,
  BatchV1Api,
  CoreV1Api,
  CustomObjectsApi,
  type HttpLibrary,
  KubeConfig,
  KubernetesObjectApi,
  NetworkingV1Api,
  RbacAuthorizationV1Api,
} from "@kubernetes/client-node";
import { BunHttpLibrary } from "./bun-http-library";

export type K8sClient = {
  core: CoreV1Api;
  apps: AppsV1Api;
  // K8s Job emission (BuildKit build pods).
  batch: BatchV1Api;
  networking: NetworkingV1Api;
  rbac: RbacAuthorizationV1Api;
  // For server-side apply + delete of arbitrary GVK objects (Application,
  // AppProject, Secret, NetworkPolicy, etc.). See apply.ts.
  objects: KubernetesObjectApi;
  // Aggregated / CRD API groups without a typed core client - e.g. reading
  // metrics.k8s.io PodMetrics (metrics-server). See metrics.ts.
  customObjects: CustomObjectsApi;
  // Exposed so background watchers (status informers) can stream events
  // off the same kubeconfig the apply path uses, without re-parsing YAML.
  kc: KubeConfig;
};

export function loadKubeconfigFromYaml(yaml: string): KubeConfig {
  const kc = new KubeConfig();
  kc.loadFromString(yaml);
  return kc;
}

export function loadKubeconfigFromBase64(b64: string): KubeConfig {
  const yaml = Buffer.from(b64, "base64").toString("utf-8");
  return loadKubeconfigFromYaml(yaml);
}

export function loadKubeconfigFromFile(path: string): KubeConfig {
  return loadKubeconfigFromYaml(readFileSync(path, "utf-8"));
}

// In-memory kubeconfig built from the same triple ArgoCD stores in its
// cluster Secret: server URL, base64 CA bundle, bearer token. Used to
// reach a vCluster directly (e.g. to write a tenant env Secret) without
// going through the ArgoCD Application path.
//
// skipTLSVerify defaults to false (verify normally). Set true ONLY for
// local-dev port-forward setups where the cert SAN doesn't include the
// localhost/host.docker.internal hostname we're connecting through.
export function loadKubeconfigFromBearer(input: {
  clusterName: string;
  server: string;
  caData: string;
  bearerToken: string;
  skipTLSVerify?: boolean;
}): KubeConfig {
  const skipTLSVerify = input.skipTLSVerify ?? false;
  const kc = new KubeConfig();
  kc.loadFromOptions({
    clusters: [
      {
        name: input.clusterName,
        server: input.server,
        // caData is only meaningful when verifying; omitting under
        // skipTLSVerify avoids the SDK warning about caData + skip.
        ...(skipTLSVerify ? {} : { caData: input.caData }),
        skipTLSVerify,
      },
    ],
    users: [{ name: input.clusterName, token: input.bearerToken }],
    contexts: [
      {
        name: input.clusterName,
        cluster: input.clusterName,
        user: input.clusterName,
      },
    ],
    currentContext: input.clusterName,
  });
  return kc;
}

// Kubeconfig for the Tailscale operator API-server-proxy reach. The proxy
// authenticates by the caller's tailnet identity and injects Kubernetes
// impersonation, so this carries NO token or client cert (anonymous user
// entry). The server MUST be the proxy's MagicDNS FQDN, never an IP +
// tls-server-name: Bun's fetch has no reliable custom SNI and BunHttpLibrary
// drops `servername`, so SNI has to come from the URL host to match the
// proxy's tailnet HTTPS cert. Public LE cert -> no caData, verify normally.
// Returned serialized so callers store it like any handed-back kubeconfig.
export function buildApiServerProxyKubeconfig(input: {
  clusterName: string;
  proxyFqdn: string;
}): string {
  const kc = new KubeConfig();
  kc.loadFromOptions({
    clusters: [
      { name: input.clusterName, server: `https://${input.proxyFqdn}:443` },
    ],
    users: [{ name: input.clusterName }],
    contexts: [
      {
        name: input.clusterName,
        cluster: input.clusterName,
        user: input.clusterName,
      },
    ],
    currentContext: input.clusterName,
  });
  return kc.exportConfig();
}

// Kubeconfig for the cf-tunnel-access reach: the API server is published at a
// Cloudflare hostname on 443, fronted by an Access application. Two differences
// from the tailnet path: the bearer token IS carried here (Access authenticates
// the console via service-token headers, but Kubernetes still needs to know
// which ServiceAccount is calling), and there is no caData - the edge presents a
// publicly-trusted certificate, so normal verification applies. The cluster's
// own CA would fail against it.
export function buildTunnelAccessKubeconfig(input: {
  clusterName: string;
  hostname: string;
  bearerToken: string;
}): string {
  const kc = new KubeConfig();
  kc.loadFromOptions({
    clusters: [
      { name: input.clusterName, server: `https://${input.hostname}` },
    ],
    users: [{ name: input.clusterName, token: input.bearerToken }],
    contexts: [
      {
        name: input.clusterName,
        cluster: input.clusterName,
        user: input.clusterName,
      },
    ],
    currentContext: input.clusterName,
  });
  return kc.exportConfig();
}

// Loads the kubeconfig the console uses to call back into the host K3s.
// Throws if not configured.
export function loadHostKubeconfig(): KubeConfig {
  const path = process.env.STACKBERTH_HOST_KUBECONFIG_PATH;
  if (path) return loadKubeconfigFromFile(path);
  const b64 = process.env.STACKBERTH_HOST_KUBECONFIG_BASE64;
  if (b64) return loadKubeconfigFromBase64(b64);
  throw new Error(
    "host kubeconfig not configured: set STACKBERTH_HOST_KUBECONFIG_PATH (preferred) or STACKBERTH_HOST_KUBECONFIG_BASE64",
  );
}

type WithConfig = { configuration: { httpApi: HttpLibrary } };
type ApiClientShape = (WithConfig & { api?: undefined }) | { api: WithConfig };

function installBunHttpFix<T>(client: T): T {
  const target = client as unknown as ApiClientShape;
  const config =
    "api" in target && target.api
      ? target.api.configuration
      : (target as WithConfig).configuration;
  config.httpApi = new BunHttpLibrary();
  return client;
}

export function createK8sClient(kc: KubeConfig): K8sClient {
  return {
    core: installBunHttpFix(kc.makeApiClient(CoreV1Api)),
    apps: installBunHttpFix(kc.makeApiClient(AppsV1Api)),
    batch: installBunHttpFix(kc.makeApiClient(BatchV1Api)),
    networking: installBunHttpFix(kc.makeApiClient(NetworkingV1Api)),
    rbac: installBunHttpFix(kc.makeApiClient(RbacAuthorizationV1Api)),
    objects: installBunHttpFix(KubernetesObjectApi.makeApiClient(kc)),
    customObjects: installBunHttpFix(kc.makeApiClient(CustomObjectsApi)),
    kc,
  };
}
