// KRR scan lifecycle primitives: apply RBAC, create the one-shot Job, read its
// terminal status, and slice the recommendation report out of its pod logs.
// Stateless single-shot operations (no polling, no DB) - the apps/api service
// drives the run loop, mirroring the helm installer / build job split.

import type { V1Pod } from "@kubernetes/client-node";
import { apply, isNotFound } from "./apply";
import type { K8sClient } from "./client";
import {
  buildKrrJob,
  buildKrrRbacManifests,
  KRR_FIELD_MANAGER,
  KRR_NAMESPACE,
} from "./krr-job";
import { type KrrResult, parseKrrReport } from "./krr-result";
import { ensureNamespace } from "./namespaces";
import { readPodLogTail } from "./pods";

export type KrrJobState = "running" | "succeeded" | "failed" | "missing";
export type KrrJobStatus = { state: KrrJobState };

// SSA-apply the SA + ClusterRole + ClusterRoleBinding. Idempotent; safe to call
// before every run. Namespace ensured first so the SA has a home.
export async function ensureKrrRbac(client: K8sClient): Promise<void> {
  await ensureNamespace(client, KRR_NAMESPACE);
  for (const obj of buildKrrRbacManifests()) {
    await apply(client, obj, { fieldManager: KRR_FIELD_MANAGER });
  }
}

export async function createKrrScanJob(
  client: K8sClient,
  jobName: string,
): Promise<void> {
  try {
    await client.batch.createNamespacedJob({
      namespace: KRR_NAMESPACE,
      body: buildKrrJob(jobName),
    });
  } catch (err: unknown) {
    if (isAlreadyExists(err)) return;
    throw err;
  }
}

export async function getKrrJobStatus(
  client: K8sClient,
  jobName: string,
): Promise<KrrJobStatus> {
  let job: Awaited<ReturnType<typeof client.batch.readNamespacedJob>>;
  try {
    job = await client.batch.readNamespacedJob({
      name: jobName,
      namespace: KRR_NAMESPACE,
    });
  } catch (err: unknown) {
    if (isNotFound(err)) return { state: "missing" };
    throw err;
  }
  if ((job.status?.succeeded ?? 0) > 0) return { state: "succeeded" };
  if ((job.status?.failed ?? 0) > 0) return { state: "failed" };
  return { state: "running" };
}

// Read the completed Job pod's logs and parse the bracketed JSON report.
// timestamps:false so the multi-line JSON round-trips verbatim; no tailLines so
// the whole report (which sits at the end of the log) is captured. Returns null
// when the pod/logs are unavailable or the report can't be parsed.
export async function readKrrReport(
  client: K8sClient,
  jobName: string,
): Promise<KrrResult | null> {
  const pod = await latestJobPod(client, jobName);
  if (!pod?.metadata?.name) return null;
  const logs = await readPodLogTail(
    client,
    KRR_NAMESPACE,
    pod.metadata.name,
    "krr",
    { timestamps: false },
  ).catch(() => "");
  return parseKrrReport(logs);
}

export async function cleanupKrrScanJob(
  client: K8sClient,
  jobName: string,
): Promise<void> {
  if (!jobName) return;
  await client.batch
    .deleteNamespacedJob({
      name: jobName,
      namespace: KRR_NAMESPACE,
      propagationPolicy: "Background",
    })
    .catch((err: unknown) => {
      if (!isNotFound(err)) throw err;
    });
}

async function latestJobPod(
  client: K8sClient,
  jobName: string,
): Promise<V1Pod | undefined> {
  const res = await client.core.listNamespacedPod({
    namespace: KRR_NAMESPACE,
    labelSelector: `batch.kubernetes.io/job-name=${jobName}`,
  });
  return res.items
    .slice()
    .sort(
      (a, b) =>
        (b.metadata?.creationTimestamp?.getTime() ?? 0) -
        (a.metadata?.creationTimestamp?.getTime() ?? 0),
    )[0];
}

function isAlreadyExists(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { code?: number; statusCode?: number };
  return e.code === 409 || e.statusCode === 409;
}
