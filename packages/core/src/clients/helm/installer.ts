// Helm chart install/uninstall primitive. Runs the chart inside the target
// cluster via a one-shot Kubernetes Job so the console image stays free of
// helm/kubectl and chart fetches use the cluster's own egress.

import type { V1Job, V1Pod } from "@kubernetes/client-node";
import { apply } from "../k8s/apply";
import type { K8sClient } from "../k8s/client";
import { ensureNamespace } from "../k8s/namespaces";
import { readPodLogTail } from "../k8s/pods";
import { ADDON_INSTALLER_NAMESPACE, POD_LOG_TAIL_LINES } from "./constants";
import {
  type HelmInstallInput,
  type HelmUninstallInput,
  synthesizeInstallJob,
  synthesizeUninstallJob,
} from "./job-synth";
import { ensureAddonInstallerRbac } from "./rbac";
import {
  applyExtrasSecret,
  applyValuesSecret,
  extrasSecretName,
  valuesSecretName,
} from "./secrets";

export type { HelmInstallInput, HelmUninstallInput } from "./job-synth";

export type HelmJobState = "running" | "succeeded" | "failed" | "missing";

export type HelmJobStatus = {
  state: HelmJobState;
  errorMessage?: string;
};

export async function installHelmChart(
  client: K8sClient,
  input: HelmInstallInput,
): Promise<{ jobName: string }> {
  await ensureNamespace(client, input.namespace);
  await ensureNamespace(client, ADDON_INSTALLER_NAMESPACE);
  await ensureAddonInstallerRbac(client);
  await applyValuesSecret(client, input.jobName, input.values);
  if (input.extra) {
    await applyExtrasSecret(client, input.jobName, input.extra.yaml);
  }
  await createOrReuseJob(client, synthesizeInstallJob(input));
  return { jobName: input.jobName };
}

// Applies a Secret to the addon's target namespace so chart pods can
// reference it via secretKeyRef before they start. SSA so re-installs
// roll the value without ownership conflicts.
export async function applyAddonSecret(
  client: K8sClient,
  spec: { name: string; namespace: string; stringData: Record<string, string> },
): Promise<void> {
  await ensureNamespace(client, spec.namespace);
  await apply(client, {
    apiVersion: "v1",
    kind: "Secret",
    metadata: { name: spec.name, namespace: spec.namespace },
    stringData: spec.stringData,
  });
}

export async function uninstallHelm(
  client: K8sClient,
  input: HelmUninstallInput,
): Promise<{ jobName: string }> {
  await ensureNamespace(client, ADDON_INSTALLER_NAMESPACE);
  await ensureAddonInstallerRbac(client);
  await createOrReuseJob(client, synthesizeUninstallJob(input));
  return { jobName: input.jobName };
}

export async function getHelmJobStatus(
  client: K8sClient,
  jobName: string,
): Promise<HelmJobStatus> {
  let job: V1Job;
  try {
    job = await client.batch.readNamespacedJob({
      name: jobName,
      namespace: ADDON_INSTALLER_NAMESPACE,
    });
  } catch (err: unknown) {
    if (isNotFound(err)) return { state: "missing" };
    throw err;
  }
  const succeeded = (job.status?.succeeded ?? 0) > 0;
  const failed = (job.status?.failed ?? 0) > 0;
  if (succeeded) return { state: "succeeded" };
  if (failed) {
    const errorMessage = await readJobFailureMessage(client, jobName);
    return { state: "failed", errorMessage };
  }
  return { state: "running" };
}

export async function cleanupHelmJob(
  client: K8sClient,
  jobName: string,
): Promise<void> {
  if (!jobName) return;
  await client.batch
    .deleteNamespacedJob({
      name: jobName,
      namespace: ADDON_INSTALLER_NAMESPACE,
      propagationPolicy: "Background",
    })
    .catch((err: unknown) => {
      if (!isNotFound(err)) throw err;
    });
  await client.core
    .deleteNamespacedSecret({
      name: valuesSecretName(jobName),
      namespace: ADDON_INSTALLER_NAMESPACE,
    })
    .catch((err: unknown) => {
      if (!isNotFound(err)) throw err;
    });
  await client.core
    .deleteNamespacedSecret({
      name: extrasSecretName(jobName),
      namespace: ADDON_INSTALLER_NAMESPACE,
    })
    .catch((err: unknown) => {
      if (!isNotFound(err)) throw err;
    });
}

async function createOrReuseJob(client: K8sClient, job: V1Job): Promise<void> {
  try {
    await client.batch.createNamespacedJob({
      namespace: ADDON_INSTALLER_NAMESPACE,
      body: job,
    });
  } catch (err: unknown) {
    if (isAlreadyExists(err)) return;
    throw err;
  }
}

async function readJobFailureMessage(
  client: K8sClient,
  jobName: string,
): Promise<string | undefined> {
  const pod = await latestJobPod(client, jobName);
  if (!pod?.metadata?.name) return undefined;
  return readPodLogTail(
    client,
    ADDON_INSTALLER_NAMESPACE,
    pod.metadata.name,
    "runner",
    { tailLines: POD_LOG_TAIL_LINES },
  ).catch(() => undefined);
}

// Read enough lines to cover an entire install's stage markers without
// truncating. ~5 stages * (start+end) = 10 markers; pad heavily for the
// helm/kubectl output between them.
const STAGE_LOG_TAIL_LINES = 500;

export type AddonStageMarker = {
  stage: string;
  status: "start" | "end" | "error";
  occurredAt: Date;
  durationMs: number | null;
  message: string | null;
};

// Tails the addon Job pod's logs and parses every `>>>STAGE:<name>:<status>:
// <unix>[:<duration_s>[:<msg>]]` marker into a structured event. Returns []
// if the pod or logs are unavailable (Job hasn't scheduled yet, pod was
// reaped, network blip). Marker lines past STAGE_LOG_TAIL_LINES are dropped.
export async function readAddonStageMarkers(
  client: K8sClient,
  jobName: string,
): Promise<AddonStageMarker[]> {
  const pod = await latestJobPod(client, jobName);
  if (!pod?.metadata?.name) return [];
  const logs = await readPodLogTail(
    client,
    ADDON_INSTALLER_NAMESPACE,
    pod.metadata.name,
    "runner",
    { tailLines: STAGE_LOG_TAIL_LINES },
  ).catch(() => "");
  return parseStageMarkers(logs);
}

function parseStageMarkers(logs: string): AddonStageMarker[] {
  if (!logs) return [];
  const out: AddonStageMarker[] = [];
  for (const rawLine of logs.split("\n")) {
    const idx = rawLine.indexOf(">>>STAGE:");
    if (idx < 0) continue;
    const payload = rawLine.slice(idx + ">>>STAGE:".length);
    const parts = payload.split(":");
    if (parts.length < 3) continue;
    const stage = parts[0];
    const status = parts[1];
    const unix = parseInt(parts[2] ?? "", 10);
    if (!stage || !status || !Number.isFinite(unix)) continue;
    if (status !== "start" && status !== "end" && status !== "error") continue;
    const durationS = parts[3] ? parseInt(parts[3], 10) : NaN;
    const msg = parts.length > 4 ? parts.slice(4).join(":").trim() : null;
    out.push({
      stage,
      status,
      occurredAt: new Date(unix * 1000),
      durationMs: Number.isFinite(durationS) ? durationS * 1000 : null,
      message: msg && msg.length > 0 ? msg : null,
    });
  }
  return out;
}

// Helm v3 stores release state as Secrets named
// `sh.helm.release.v1.<release>.v<N>` in the release namespace, labeled
// owner=helm,name=<release>,status=<deployed|failed|...>. We only care
// whether ANY deployed revision exists; that's enough to adopt the release
// into our DB without needing to read its contents.
export type HelmReleaseInfo = {
  installed: boolean;
  chartVersion?: string;
};

export async function helmReleaseInfo(
  client: K8sClient,
  namespace: string,
  releaseName: string,
): Promise<HelmReleaseInfo> {
  let res: { items: { metadata?: { labels?: Record<string, string> } }[] };
  try {
    res = await client.core.listNamespacedSecret({
      namespace,
      labelSelector: `owner=helm,name=${releaseName},status=deployed`,
    });
  } catch (err: unknown) {
    if (isNotFound(err)) return { installed: false };
    return { installed: false };
  }
  if (res.items.length === 0) return { installed: false };
  const chartVersion = res.items
    .map((s) => s.metadata?.labels?.version)
    .find((v): v is string => typeof v === "string" && v.length > 0);
  return { installed: true, chartVersion };
}

async function latestJobPod(
  client: K8sClient,
  jobName: string,
): Promise<V1Pod | undefined> {
  const res = await client.core.listNamespacedPod({
    namespace: ADDON_INSTALLER_NAMESPACE,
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
  return statusCode(err) === 409;
}

function isNotFound(err: unknown): boolean {
  return statusCode(err) === 404;
}

function statusCode(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as { code?: number; statusCode?: number };
  return e.code ?? e.statusCode;
}
