// A Ready pod is not a reachable URL - DNS, ingress, and TLS settle after the
// readiness probe passes. This watcher black-box-probes the public URL and
// only marks the Endpoint step SUCCEEDED once it actually serves. Non-fatal:
// timeout resolves SUCCEEDED with a note (a slow edge must never turn a
// running app red).
//
// The probe and the four step-writing activities are exported because the
// durable workflow drives the same sequence as memoized steps; the loop below
// is the inline dispatcher's copy of that sequence.

import {
  BUILD_STEP_STATUS,
  type BuildStepStatus,
  ENDPOINT_STEP_ORDINAL,
} from "@aliturki/stackberth-common/schemas";
import { buildStepsRepository } from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { sleep } from "../lib/sleep";
import {
  describeProbe,
  ENDPOINT_READINESS_TIMING,
  type EndpointProbe,
  isEndpointServing,
} from "./endpoint-readiness.policy";

export type EndpointWatchInput = {
  buildJobId: string;
  url: string | null;
  isPublic: boolean;
};

type WatchInput = EndpointWatchInput;

export function startEndpointReadinessWatcher(input: WatchInput): void {
  void run(input).catch((err: unknown) =>
    console.error(
      "[endpoint-readiness-watcher] unexpected",
      input.buildJobId,
      errorMessage(err),
    ),
  );
}

async function run(input: WatchInput): Promise<void> {
  if (!input.isPublic || !input.url) {
    await markEndpointSkipped(input.buildJobId);
    return;
  }

  await markEndpointRunning(input.buildJobId);

  const deadline = Date.now() + ENDPOINT_READINESS_TIMING.timeoutMs;
  let lastNote = "";
  while (Date.now() < deadline) {
    const probe = await probeEndpoint(input.url);
    if (probe.status !== null && isEndpointServing(probe.status)) {
      await markEndpointServing(input.buildJobId, input.url, probe.status);
      return;
    }
    lastNote = describeProbe(probe);
    await sleep(ENDPOINT_READINESS_TIMING.pollIntervalMs);
  }

  await markEndpointUnconfirmed(input.buildJobId, input.url, lastNote);
}

export async function probeEndpoint(url: string): Promise<EndpointProbe> {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(ENDPOINT_READINESS_TIMING.requestTimeoutMs),
    });
    return { status: res.status };
  } catch (err: unknown) {
    return { status: null, error: errorMessage(err) };
  }
}

export function markEndpointSkipped(buildJobId: string): Promise<void> {
  return setStep(
    buildJobId,
    BUILD_STEP_STATUS.SKIPPED,
    "This app has no public URL.",
  );
}

export function markEndpointRunning(buildJobId: string): Promise<void> {
  return setStep(buildJobId, BUILD_STEP_STATUS.RUNNING);
}

export async function markEndpointServing(
  buildJobId: string,
  url: string,
  status: number,
): Promise<void> {
  await setStep(buildJobId, BUILD_STEP_STATUS.SUCCEEDED);
  await setLog(
    buildJobId,
    `${url} responded ${status} - the URL is live and serving.`,
  );
}

// Resolves SUCCEEDED, never FAILED: a slow edge must not turn a running app
// red. The note tells the tenant what the probe was still waiting on.
export async function markEndpointUnconfirmed(
  buildJobId: string,
  url: string,
  note: string,
): Promise<void> {
  const minutes = Math.round(ENDPOINT_READINESS_TIMING.timeoutMs / 60_000);
  await setStep(buildJobId, BUILD_STEP_STATUS.SUCCEEDED);
  await setLog(
    buildJobId,
    `The app is running, but ${url} did not confirm reachable within ${minutes} minutes of checking (${note}). This is usually a TLS certificate still finalizing and typically clears within a few minutes.`,
  );
}

async function setStep(
  buildJobId: string,
  status: BuildStepStatus,
  message: string | null = null,
): Promise<void> {
  await buildStepsRepository
    .setStepStatus(buildJobId, ENDPOINT_STEP_ORDINAL, status, message)
    .catch((err: unknown) =>
      console.warn(
        "[endpoint-readiness-watcher] setStepStatus failed",
        { buildJobId, status },
        errorMessage(err),
      ),
    );
}

async function setLog(buildJobId: string, log: string): Promise<void> {
  await buildStepsRepository
    .setStepLogIfEmpty(buildJobId, ENDPOINT_STEP_ORDINAL, log)
    .catch(() => {});
}
