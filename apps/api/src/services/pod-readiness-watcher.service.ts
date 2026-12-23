// SUCCEEDED only when Pod.status.conditions[Ready]=True, not just
// phase=Running (container can be up but not serving). Fire-and-forget;
// orphaned RUNNING steps are acceptable until a reconciler exists.

import { DURABLE_JOB_KIND } from "@aliturki/stackberth-common/constants";
import {
  BUILD_STEP_STATUS,
  type BuildStepStatus,
  ENDPOINT_STEP_ORDINAL,
  RUN_STEP_ORDINAL,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import { buildStepsRepository } from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { sleep } from "../lib/sleep";
import { getDurableDispatcher } from "./durable";

const POLL_INTERVAL_MS = 3_000;
const TIMEOUT_MS = 5 * 60 * 1000;

// ContainerCreating / PodInitializing are normal startup, not in this set.
const FAILURE_REASONS = new Set<string>([
  "ImagePullBackOff",
  "ErrImagePull",
  "ErrImageNeverPull",
  "InvalidImageName",
  "ErrInvalidImageName",
  "CrashLoopBackOff",
  "CreateContainerConfigError",
  "CreateContainerError",
  "RunContainerError",
  "ContainerCannotRun",
]);

type WatchInput = {
  buildJobId: string;
  client: k8s.K8sClient;
  namespace: string;
  serviceSlug: string;
  endpoint: { url: string | null; isPublic: boolean };
};

type PodStatus = {
  phase?: string;
  reason?: string;
  conditions?: Array<{ type?: string; status?: string; reason?: string }>;
  containerStatuses?: Array<{
    state?: { waiting?: { reason?: string; message?: string } };
    lastState?: { terminated?: { reason?: string; exitCode?: number } };
  }>;
};

export function startPodReadinessWatcher(input: WatchInput): void {
  void run(input).catch((err: unknown) =>
    console.error(
      "[pod-readiness-watcher] unexpected",
      input.buildJobId,
      errorMessage(err),
    ),
  );
}

async function run(input: WatchInput): Promise<void> {
  await setStep(input, RUN_STEP_ORDINAL, BUILD_STEP_STATUS.RUNNING);

  const deadline = Date.now() + TIMEOUT_MS;
  let lastPodName: string | undefined;
  let markedFailed = false;
  while (Date.now() < deadline) {
    const { pod, status } = await fetchLatestPod(input).catch(() => ({
      pod: null,
      status: null,
    }));
    if (status) {
      lastPodName = pod?.metadata?.name ?? lastPodName;
      const ready =
        (status.conditions ?? []).find((c) => c.type === "Ready")?.status ===
        "True";
      if (ready) {
        // Flips a previous FAILED (transient BackOff) back to SUCCEEDED.
        await setStep(input, RUN_STEP_ORDINAL, BUILD_STEP_STATUS.SUCCEEDED);
        await captureStepLog(input, RUN_STEP_ORDINAL, lastPodName);
        await getDurableDispatcher().dispatch({
          kind: DURABLE_JOB_KIND["endpoint-readiness"],
          payload: {
            buildJobId: input.buildJobId,
            url: input.endpoint.url,
            isPublic: input.endpoint.isPublic,
          },
        });
        return;
      }
      const failure = detectFailureReason(status);
      if (failure && !markedFailed) {
        // Surface failure immediately; keep polling in case kubelet recovers.
        await setStep(
          input,
          RUN_STEP_ORDINAL,
          BUILD_STEP_STATUS.FAILED,
          failure,
        );
        await captureStepLog(input, RUN_STEP_ORDINAL, lastPodName);
        markedFailed = true;
      }
    }
    await sleep(POLL_INTERVAL_MS);
  }
  if (!markedFailed) {
    await setStep(
      input,
      RUN_STEP_ORDINAL,
      BUILD_STEP_STATUS.FAILED,
      "timed out waiting for pod to become ready",
    );
    await captureStepLog(input, RUN_STEP_ORDINAL, lastPodName);
  }
  await setStep(
    input,
    ENDPOINT_STEP_ORDINAL,
    BUILD_STEP_STATUS.SKIPPED,
    "Skipped - the app did not start.",
  );
}

async function fetchLatestPod(input: WatchInput): Promise<{
  pod: { metadata?: { name?: string } } | null;
  status: PodStatus | null;
}> {
  const pods = await k8s.listNamespacedPods(input.client, input.namespace, {
    labelSelector: `app.kubernetes.io/name=${input.serviceSlug}`,
  });
  if (pods.length === 0) return { pod: null, status: null };
  const sorted = pods
    .slice()
    .sort(
      (a, b) =>
        new Date(b.metadata?.creationTimestamp ?? 0).getTime() -
        new Date(a.metadata?.creationTimestamp ?? 0).getTime(),
    );
  const pod = sorted[0] ?? null;
  return {
    pod,
    status: (pod?.status as PodStatus | undefined) ?? null,
  };
}

async function captureStepLog(
  input: WatchInput,
  ordinal: number,
  podName: string | undefined,
): Promise<void> {
  if (!podName) {
    await buildStepsRepository
      .setStepLogIfEmpty(
        input.buildJobId,
        ordinal,
        `No pod found with label app.kubernetes.io/name=${input.serviceSlug} in namespace ${input.namespace}.\n\nThe Deployment was applied but no Pod was created yet. Likely the Deployment controller is still scheduling.`,
      )
      .catch(() => {});
    return;
  }
  const lines: string[] = [];
  lines.push(`Pod: ${podName}`);
  lines.push(`Namespace: ${input.namespace}`);

  const appLog = await readContainerLog(input, podName);
  if (appLog) {
    lines.push("\nContainer output:");
    lines.push(appLog);
  }

  const events = await k8s
    .listPodEvents(input.client, input.namespace, podName, { limit: 20 })
    .catch(() => []);
  if (events.length === 0) {
    lines.push("\n(no events recorded for this pod)");
  } else {
    lines.push("\nEvents (oldest first):");
    for (const e of events) {
      const ts = e.lastTimestamp ?? e.firstTimestamp ?? "?";
      const count = e.count && e.count > 1 ? ` (x${e.count})` : "";
      lines.push(`  ${ts} [${e.type}] ${e.reason}${count}: ${e.message}`);
    }
  }
  await buildStepsRepository
    .setStepLogIfEmpty(input.buildJobId, ordinal, lines.join("\n"))
    .catch(() => {});
}

// A crashed container's stdout lives under `previous`; a running one under
// the current attempt. Try both so the crash reason surfaces either way.
async function readContainerLog(
  input: WatchInput,
  podName: string,
): Promise<string> {
  const read = (previous: boolean) =>
    k8s
      .readPodLogTail(
        input.client,
        input.namespace,
        podName,
        input.serviceSlug,
        {
          tailLines: 5000,
          previous,
        },
      )
      .catch(() => "");
  const previous = (await read(true)).trim();
  if (previous) return previous;
  return (await read(false)).trim();
}

function detectFailureReason(status: PodStatus): string | null {
  if (status.phase === "Failed") return status.reason ?? "pod failed";

  if (status.phase === "Pending") {
    const sched = (status.conditions ?? []).find(
      (c) => c.type === "PodScheduled",
    );
    if (sched?.status === "False" && sched.reason === "Unschedulable") {
      return "Unschedulable";
    }
  }

  for (const cs of status.containerStatuses ?? []) {
    const r = cs.state?.waiting?.reason;
    if (typeof r === "string" && FAILURE_REASONS.has(r)) return r;
  }
  return null;
}

async function setStep(
  input: WatchInput,
  ordinal: number,
  status: BuildStepStatus,
  message: string | null = null,
): Promise<void> {
  await buildStepsRepository
    .setStepStatus(input.buildJobId, ordinal, status, message)
    .catch((err: unknown) =>
      console.warn(
        "[pod-readiness-watcher] setStepStatus failed",
        { buildJobId: input.buildJobId, ordinal, status },
        errorMessage(err),
      ),
    );
}
