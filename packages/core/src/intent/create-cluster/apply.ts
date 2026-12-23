// Idempotent: each step is SSA on a deterministic object; re-run after failure finishes the rest.

import type { V1Secret } from "@kubernetes/client-node";
import { upsertApplication, upsertClusterSecret } from "../../clients/argocd";
import { getObject } from "../../clients/k8s/apply";
import type { K8sClient } from "../../clients/k8s/client";
import {
  argocdClusterSecretName,
  vclusterKubeconfigSecretName,
} from "./naming";
import type { CreateClusterPlan } from "./plan";

export type CreateClusterApplyResult = {
  status: "provisioning" | "ready";
  kubeconfigSecretRef: string | null;
  message: string | null;
};

export async function applyCreateCluster(
  hostClient: K8sClient,
  plan: CreateClusterPlan,
  input: { orgSlug: string; clusterSlug: string },
  opts: { waitForKubeconfigMs?: number } = {},
): Promise<CreateClusterApplyResult> {
  await upsertApplication(hostClient, plan.vclusterApplication);

  const kubeconfigName = vclusterKubeconfigSecretName(
    input.orgSlug,
    input.clusterSlug,
  );
  const kubeconfigSecret = await pollForSecret(hostClient, {
    name: kubeconfigName,
    namespace: plan.hostNamespace,
    timeoutMs: opts.waitForKubeconfigMs ?? 30_000,
  });

  if (!kubeconfigSecret) {
    return {
      status: "provisioning",
      kubeconfigSecretRef: null,
      message:
        "vCluster Application created; awaiting kubeconfig Secret. Retry from the detail page in ~60s.",
    };
  }

  const parsed = parseVclusterKubeconfig(kubeconfigSecret);
  await upsertClusterSecret(hostClient, {
    name: argocdClusterSecretName(input.orgSlug, input.clusterSlug),
    clusterName: plan.argocdClusterName,
    server: parsed.server,
    caData: parsed.caData,
    bearerToken: parsed.bearerToken,
  });

  await upsertApplication(hostClient, plan.vclusterSecurityApplication);

  return {
    status: "ready",
    kubeconfigSecretRef: argocdClusterSecretName(
      input.orgSlug,
      input.clusterSlug,
    ),
    message: null,
  };
}

async function pollForSecret(
  client: K8sClient,
  opts: { name: string; namespace: string; timeoutMs: number },
): Promise<V1Secret | null> {
  const deadline = Date.now() + opts.timeoutMs;
  while (Date.now() < deadline) {
    const obj = await getObject<V1Secret>(client, {
      apiVersion: "v1",
      kind: "Secret",
      name: opts.name,
      namespace: opts.namespace,
    });
    if (obj?.data?.config) return obj;
    await sleep(3_000);
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

type ParsedKubeconfig = {
  server: string;
  caData: string;
  bearerToken: string;
};

// Regex-based to avoid a YAML lib for one stable shape (vcluster operator kubeconfig).
function parseVclusterKubeconfig(secret: V1Secret): ParsedKubeconfig {
  const b64 = secret.data?.config;
  if (!b64) throw new Error("kubeconfig Secret missing .data.config");
  const yaml = Buffer.from(b64, "base64").toString("utf-8");

  const server = yaml.match(/server:\s*(\S+)/)?.[1];
  const caData = yaml.match(/certificate-authority-data:\s*(\S+)/)?.[1];
  const bearerToken = yaml.match(/token:\s*(\S+)/)?.[1];

  if (!server || !caData || !bearerToken) {
    throw new Error(
      "kubeconfig YAML missing expected fields (server / ca-data / token)",
    );
  }
  return { server, caData, bearerToken };
}
