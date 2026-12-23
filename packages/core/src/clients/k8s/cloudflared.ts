// In-cluster cloudflared connector for reachMode=tunnel host clusters. The
// console SSA-applies a Namespace + Secret (the connector token) + Deployment;
// cloudflared dials out to Cloudflare's edge, so no inbound public IP is
// needed. The tunnel itself + its ingress config are managed remotely via the
// CF API (clients/cloudflare/cfd-tunnel.ts); this connector only needs the
// token. Modeled on ensureBuildPrimitives - typed manifests, idempotent SSA.

import { createHash } from "node:crypto";
import type {
  KubernetesObject,
  V1Deployment,
  V1Namespace,
  V1Secret,
} from "@kubernetes/client-node";
import { apply, deleteObject } from "./apply";
import type { K8sClient } from "./client";
import { listNamespacedPods } from "./pods";

export const CLOUDFLARED_FIELD_MANAGER = "stackberth-console-tunnel";
export const CLOUDFLARED_NAMESPACE = "cloudflare-tunnel";
const RELEASE_NAME = "cloudflared";
const TOKEN_SECRET_NAME = "cloudflared-token";
const TOKEN_SECRET_KEY = "token";
// Pinned cloudflared image. cloudflared is backward-compatible with the edge;
// pin so a node restart can't silently pull a breaking build. Tags are on
// Docker Hub (cloudflare/cloudflared).
const CLOUDFLARED_IMAGE = "cloudflare/cloudflared:2026.6.1";
const DEFAULT_REPLICAS = 2;

const LABELS = {
  "app.kubernetes.io/name": RELEASE_NAME,
  "app.kubernetes.io/part-of": "stackberth-console",
  "app.kubernetes.io/component": "tunnel-connector",
} as const;

export type CloudflaredInput = {
  // The connector token from GET .../cfd_tunnel/{id}/token.
  tunnelToken: string;
  replicas?: number;
};

export function buildCloudflaredManifests(
  input: CloudflaredInput,
): KubernetesObject[] {
  return [
    namespaceManifest(),
    tokenSecretManifest(input.tunnelToken),
    deploymentManifest(input.replicas ?? DEFAULT_REPLICAS, input.tunnelToken),
  ];
}

// SSA-apply the connector. Idempotent, and safe under token rotation: the pod
// template carries a token-hash annotation, so applying a new token changes
// the template and rolls the Deployment (env valueFrom alone would leave
// running pods connected to the old tunnel forever).
export async function ensureCloudflared(
  client: K8sClient,
  input: CloudflaredInput,
): Promise<void> {
  for (const obj of buildCloudflaredManifests(input)) {
    await apply(client, obj, { fieldManager: CLOUDFLARED_FIELD_MANAGER });
  }
}

// Remove the connector on cluster teardown / reach-mode change. Best-effort;
// deletes the Deployment + Secret (leaves the Namespace, which is cheap and
// avoids racing other tenants of the ns - there are none, but the ns delete
// can hang on finalizers).
export async function removeCloudflared(client: K8sClient): Promise<void> {
  await deleteObject(client, {
    apiVersion: "apps/v1",
    kind: "Deployment",
    name: RELEASE_NAME,
    namespace: CLOUDFLARED_NAMESPACE,
  });
  await deleteObject(client, {
    apiVersion: "v1",
    kind: "Secret",
    name: TOKEN_SECRET_NAME,
    namespace: CLOUDFLARED_NAMESPACE,
  });
}

export type CloudflaredConnectorStatus = {
  totalPods: number;
  readyPods: number;
  // Pod phase -> count (Running / Pending / Failed / ...), for surfacing why a
  // connector is not ready.
  phases: Record<string, number>;
};

// Live readiness of the connector Deployment's pods. Direct list read (no
// informer); the caller bounds it and decides what an error means. A pod counts
// ready only when its Ready condition is True.
export async function readCloudflaredStatus(
  client: K8sClient,
): Promise<CloudflaredConnectorStatus> {
  const pods = await listNamespacedPods(client, CLOUDFLARED_NAMESPACE, {
    labelSelector: `app.kubernetes.io/name=${RELEASE_NAME}`,
  });
  const phases: Record<string, number> = {};
  let readyPods = 0;
  for (const pod of pods) {
    const phase = pod.status?.phase ?? "Unknown";
    phases[phase] = (phases[phase] ?? 0) + 1;
    const ready = pod.status?.conditions?.some(
      (c) => c.type === "Ready" && c.status === "True",
    );
    if (ready) readyPods += 1;
  }
  return { totalPods: pods.length, readyPods, phases };
}

function namespaceManifest(): V1Namespace {
  return {
    apiVersion: "v1",
    kind: "Namespace",
    metadata: { name: CLOUDFLARED_NAMESPACE, labels: { ...LABELS } },
  };
}

function tokenSecretManifest(token: string): V1Secret {
  return {
    apiVersion: "v1",
    kind: "Secret",
    metadata: {
      name: TOKEN_SECRET_NAME,
      namespace: CLOUDFLARED_NAMESPACE,
      labels: { ...LABELS },
    },
    type: "Opaque",
    stringData: { [TOKEN_SECRET_KEY]: token },
  };
}

function deploymentManifest(replicas: number, token: string): V1Deployment {
  const tokenHash = createHash("sha256")
    .update(token)
    .digest("hex")
    .slice(0, 16);
  return {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: RELEASE_NAME,
      namespace: CLOUDFLARED_NAMESPACE,
      labels: { ...LABELS },
    },
    spec: {
      replicas,
      selector: { matchLabels: { "app.kubernetes.io/name": RELEASE_NAME } },
      template: {
        metadata: {
          labels: { ...LABELS },
          annotations: { "stackberth.dev/token-hash": tokenHash },
        },
        spec: {
          containers: [
            {
              name: RELEASE_NAME,
              image: CLOUDFLARED_IMAGE,
              // Remote-managed: no local config; the token carries the tunnel
              // id + the account route. --no-autoupdate because the image is
              // pinned and replaced by re-applying, not self-mutating in place.
              args: [
                "tunnel",
                "--no-autoupdate",
                "--metrics",
                "0.0.0.0:2000",
                "run",
              ],
              env: [
                {
                  name: "TUNNEL_TOKEN",
                  valueFrom: {
                    secretKeyRef: {
                      name: TOKEN_SECRET_NAME,
                      key: TOKEN_SECRET_KEY,
                    },
                  },
                },
              ],
              livenessProbe: {
                httpGet: { path: "/ready", port: 2000 },
                initialDelaySeconds: 10,
                periodSeconds: 10,
              },
              resources: {
                requests: { cpu: "50m", memory: "64Mi" },
                limits: { memory: "256Mi" },
              },
            },
          ],
        },
      },
    },
  };
}
