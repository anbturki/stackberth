import {
  BUILD_JOB_STATUS,
  BUILD_STEP_STATUS,
  DEPLOY_STEP_ORDINAL,
  ENDPOINT_STEP_ORDINAL,
  PIPELINE_STATUS,
  TERMINAL_BUILD_JOB_STATUSES,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  buildJobsRepository,
  buildStepsRepository,
} from "@aliturki/stackberth-db";
import { Elysia } from "elysia";
import * as z from "zod";
import { errorMessage, NotFoundError } from "../lib/errors";
import { hostClientForOrg } from "../lib/host-cluster-registry";
import {
  serializeBuildJob,
  serializeBuildJobWithPipeline,
  serializeBuildStep,
} from "../lib/serialize";
import { type SseEvent, sseResponse } from "../lib/sse";
import { authPlugin } from "../plugins/auth.plugin";
import { buildOrchestratorService } from "../services/build-orchestrator.service";

const TERMINAL_SET = new Set<string>(TERMINAL_BUILD_JOB_STATUSES);
const LOG_ATTACH_POLL_MS = 2_000;
// Safety bound on runtime-step following (~2s * 200 = ~6.6min), just past the
// pod-readiness-watcher's 5-min timeout so the stream always terminates.
const MAX_RUNTIME_TICKS = 200;

function logContainerFor(status: string): string {
  return status === BUILD_JOB_STATUS.CLONING ? "git-clone" : "buildkit";
}

function containerForOrdinal(ordinal: number): string {
  return ordinal === 1 ? "git-clone" : "buildkit";
}

// @kubernetes/client-node surfaces terminated-container 204s as a thrown Error with "HTTP-Code: 204".
function isContainerGoneError(err: unknown): boolean {
  const msg = errorMessage(err);
  return msg.includes("HTTP-Code: 204") || msg.includes("204");
}

function isContainerTerminated(
  pod: { status?: unknown } | null,
  containerName: string,
): boolean {
  const status = (pod?.status ?? {}) as {
    initContainerStatuses?: Array<{
      name?: string;
      state?: { terminated?: unknown };
    }>;
    containerStatuses?: Array<{
      name?: string;
      state?: { terminated?: unknown };
    }>;
  };
  const all = [
    ...(status.initContainerStatuses ?? []),
    ...(status.containerStatuses ?? []),
  ];
  const match = all.find((c) => c.name === containerName);
  return Boolean(match?.state?.terminated);
}

const STEP_TERMINAL = new Set<string>([
  BUILD_STEP_STATUS.SUCCEEDED,
  BUILD_STEP_STATUS.FAILED,
  BUILD_STEP_STATUS.SKIPPED,
]);

type StepLogRow = {
  ordinal: number;
  name: string;
  status: string;
  logBytes: string | null;
};

// Emit one step's captured log block, prefixed with a header, exactly once.
// `flushed` dedupes across ticks and reconnects so a long-lived stream never
// repeats a block. Build-phase steps we live-tailed are pre-marked flushed by
// the caller so their persisted bytes don't duplicate the live output.
function flushStepLog(
  step: StepLogRow,
  emit: (event: SseEvent) => void,
  flushed: Set<number>,
): void {
  if (flushed.has(step.ordinal) || !STEP_TERMINAL.has(step.status)) return;
  flushed.add(step.ordinal);
  emit({ event: "log", data: { line: `==> ${step.name}` } });
  for (const line of (step.logBytes ?? "").split("\n")) {
    emit({ event: "log", data: { line } });
  }
}

function pipelineStatusString(steps: ReadonlyArray<StepLogRow>): string {
  return steps.some((s) => s.status === BUILD_STEP_STATUS.FAILED)
    ? PIPELINE_STATUS.FAILED
    : PIPELINE_STATUS.SUCCEEDED;
}

export const buildsRoute = new Elysia({
  prefix: "/api/builds",
  tags: ["builds"],
})
  .use(authPlugin)
  .get(
    "/:id",
    async ({ params, orgId }) => {
      const row = await buildJobsRepository.getById(params.id, orgId);
      if (!row) throw new NotFoundError("Build");
      const steps = await buildStepsRepository.listByBuild(row.id);
      return serializeBuildJobWithPipeline(row, steps);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Get a build_job by id (org-scoped) with derived pipelineStatus",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/steps",
    async ({ params, orgId }) => {
      const build = await buildJobsRepository.getById(params.id, orgId);
      if (!build) throw new NotFoundError("Build");
      const steps = await buildStepsRepository.listByBuild(build.id);
      return steps.map(serializeBuildStep);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "List ordered build steps with status + timing for a build",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/steps/:stepId/log",
    async ({ params, orgId }) => {
      const build = await buildJobsRepository.getById(params.id, orgId);
      if (!build) throw new NotFoundError("Build");
      const step = await buildStepsRepository.getById(params.stepId);
      if (!step || step.buildJobId !== build.id)
        throw new NotFoundError("Step");
      return { logBytes: step.logBytes };
    },
    {
      auth: true,
      params: z.object({ id: z.string(), stepId: z.string() }),
      detail: {
        summary: "Get the captured log for a single build step",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/steps/:stepId/log-stream",
    async ({ params, orgId, request }) => {
      const build = await buildJobsRepository.getById(params.id, orgId);
      if (!build) throw new NotFoundError("Build");
      const step = await buildStepsRepository.getById(params.stepId);
      if (!step || step.buildJobId !== build.id)
        throw new NotFoundError("Step");
      return sseResponse(request, (emit) => {
        if (
          step.status === "succeeded" ||
          step.status === "failed" ||
          step.status === "skipped"
        ) {
          const text = step.logBytes ?? "";
          if (text.length > 0) {
            for (const line of text.split("\n")) {
              emit({ event: "log", data: { line } });
            }
          }
          emit({ event: "done", data: { status: step.status } });
          return () => {};
        }
        // The build has finished but this step never reached a terminal
        // status (e.g. its terminal transition was missed while the build
        // Pod was already reclaimed). The Pod is gone, so probing it would
        // only yield a confusing "not found". Serve whatever we persisted;
        // say so plainly if nothing was captured.
        if (TERMINAL_SET.has(build.status)) {
          const text = step.logBytes ?? "";
          if (text.length > 0) {
            for (const line of text.split("\n")) {
              emit({ event: "log", data: { line } });
            }
          } else {
            emit({
              event: "log",
              data: { line: "Logs are no longer available for this step." },
            });
          }
          emit({ event: "done", data: { status: step.status } });
          return () => {};
        }
        if (step.ordinal === 0) {
          emit({
            event: "log",
            data: { line: "Waiting for build slot..." },
          });
          return () => {};
        }
        if (step.status === "queued") {
          emit({
            event: "log",
            data: { line: "Step hasn't started yet." },
          });
          return () => {};
        }
        // Runtime steps (Deploy/Run) have no build-pod container; don't fall through.
        if (step.ordinal >= 4) {
          if (step.statusMessage) {
            emit({ event: "log", data: { line: step.statusMessage } });
          } else {
            emit({
              event: "log",
              data: {
                line: "Watching Pod state; logs will appear on terminal transition.",
              },
            });
          }
          return () => {};
        }
        if (!build.k8sJobName || !build.k8sNamespace) {
          emit({
            event: "log",
            data: { line: "Build Pod has not started yet." },
          });
          return () => {};
        }
        const container = containerForOrdinal(step.ordinal);
        let stop: (() => void) | null = null;
        void (async () => {
          try {
            const client = (await hostClientForOrg(orgId)).client;
            const pod = await k8s.getBuildJobPod(
              client,
              build.k8sNamespace as string,
              build.k8sJobName as string,
            );
            if (!pod?.metadata?.name) {
              emit({
                event: "log",
                data: { line: "Build logs are not available yet." },
              });
              return;
            }
            const containerTerminated = isContainerTerminated(pod, container);
            if (containerTerminated) {
              const text = await k8s
                .readPodLogTail(
                  client,
                  build.k8sNamespace as string,
                  pod.metadata.name,
                  container,
                  { tailLines: 5000 },
                )
                .catch(() => "");
              if (text.length > 0) {
                for (const line of text.split("\n")) {
                  emit({ event: "log", data: { line } });
                }
              }
              emit({
                event: "done",
                data: { status: "container-terminated" },
              });
              return;
            }
            try {
              stop = await k8s.streamPodLogs(
                client,
                build.k8sNamespace as string,
                pod.metadata.name,
                container,
                (line) => emit({ event: "log", data: { line } }),
                { tailLines: 5000 },
              );
            } catch (streamErr) {
              if (isContainerGoneError(streamErr)) {
                const text = await k8s
                  .readPodLogTail(
                    client,
                    build.k8sNamespace as string,
                    pod.metadata.name,
                    container,
                    { tailLines: 5000 },
                  )
                  .catch(() => "");
                if (text.length > 0) {
                  for (const line of text.split("\n")) {
                    emit({ event: "log", data: { line } });
                  }
                }
                emit({
                  event: "done",
                  data: { status: "container-terminated" },
                });
                return;
              }
              throw streamErr;
            }
          } catch (err) {
            emit({
              event: "log",
              data: {
                line: `Log stream error: ${errorMessage(err)}`,
              },
            });
          }
        })();
        return () => {
          if (stop) stop();
        };
      });
    },
    {
      auth: true,
      params: z.object({ id: z.string(), stepId: z.string() }),
      detail: {
        summary:
          "SSE stream for a single build step. Terminal steps replay captured bytes; running steps live-tail the matching container (git-clone for clone, buildkit for build + push).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/cancel",
    async ({ params, orgId }) => {
      const row = await buildOrchestratorService.cancel(orgId, params.id);
      return serializeBuildJob(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Cancel an in-flight or queued build. Idempotent on terminal status. Deletes the K8s Job best-effort if one was spawned.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/logs",
    async ({ params, orgId, request }) => {
      const row = await buildJobsRepository.getById(params.id, orgId);
      if (!row) throw new NotFoundError("Build");
      // Attach-loop rather than one-shot: subscribers connect right after
      // the deploy is enqueued, before the Pod exists. Poll the row until a
      // tail can attach, and re-attach when the active container changes
      // (git-clone -> buildkit).
      return sseResponse(request, (emit, signal) => {
        let stop: (() => void) | null = null;
        let attached: string | null = null;
        let everAttached = false;
        let lastNote: string | null = null;
        let inFlight = false;
        let timer: ReturnType<typeof setInterval> | null = null;
        let runtimeTicks = 0;
        const flushed = new Set<number>();

        const note = (line: string) => {
          if (lastNote === line) return;
          lastNote = line;
          emit({ event: "log", data: { line } });
        };
        const finish = (status: string) => {
          emit({ event: "status", data: { status } });
          if (stop) {
            stop();
            stop = null;
          }
          if (timer) clearInterval(timer);
          timer = null;
        };

        const tick = async () => {
          if (inFlight || signal.aborted) return;
          inFlight = true;
          try {
            const build = await buildJobsRepository.getById(params.id, orgId);
            if (!build || signal.aborted) return;
            if (TERMINAL_SET.has(build.status)) {
              // The image build is done and its Pod is gone. The deploy is not:
              // one stream carries the whole pipeline, so keep going and flush
              // each runtime step (Deploy/Run/Endpoint) as it completes.
              const steps = (
                await buildStepsRepository.listByBuild(build.id)
              ).sort((a, b) => a.ordinal - b.ordinal);
              // Build-phase bytes only replay if we never live-tailed them
              // (opening a finished build); otherwise mark them shown so the
              // persisted copy doesn't duplicate the live output.
              if (everAttached) {
                for (let o = 0; o < DEPLOY_STEP_ORDINAL; o++) flushed.add(o);
              } else {
                for (const s of steps) {
                  if (s.ordinal < DEPLOY_STEP_ORDINAL)
                    flushStepLog(s, emit, flushed);
                }
              }
              for (const s of steps) {
                if (s.ordinal >= DEPLOY_STEP_ORDINAL)
                  flushStepLog(s, emit, flushed);
              }
              const endpoint = steps.find(
                (s) => s.ordinal === ENDPOINT_STEP_ORDINAL,
              );
              runtimeTicks += 1;
              const pipelineDone =
                (endpoint !== undefined &&
                  STEP_TERMINAL.has(endpoint.status)) ||
                runtimeTicks > MAX_RUNTIME_TICKS;
              if (pipelineDone) {
                if (flushed.size === 0)
                  note("Logs are no longer available for this build.");
                finish(pipelineStatusString(steps));
              }
              return;
            }
            if (build.status === BUILD_JOB_STATUS.QUEUED) {
              note("Waiting for build slot...");
              return;
            }
            if (!build.k8sJobName || !build.k8sNamespace) {
              note("Build Pod has not started yet.");
              return;
            }
            const container = logContainerFor(build.status);
            if (attached === container) return;
            const client = (await hostClientForOrg(orgId)).client;
            const pod = await k8s.getBuildJobPod(
              client,
              build.k8sNamespace,
              build.k8sJobName,
            );
            if (!pod?.metadata?.name || signal.aborted) return;
            note(`==> ${container === "git-clone" ? "Clone" : "Build"}`);
            const nextStop = await k8s.streamPodLogs(
              client,
              build.k8sNamespace,
              pod.metadata.name,
              container,
              (line) => emit({ event: "log", data: { line } }),
              { tailLines: 500 },
            );
            if (signal.aborted) {
              nextStop();
              return;
            }
            if (stop) stop();
            stop = nextStop;
            attached = container;
            everAttached = true;
          } catch (err) {
            // Container not up yet or transient apiserver error: retry on
            // the next tick unless we already have a live tail. The note's
            // text must stay constant - it dedupes by exact string - so the
            // varying error detail goes to the server log only.
            if (!attached) {
              console.warn("[build-logs] tail attach retry", {
                buildId: params.id,
                err: errorMessage(err),
              });
              note("Waiting for log stream...");
            }
          } finally {
            inFlight = false;
          }
        };

        void tick();
        timer = setInterval(() => void tick(), LOG_ATTACH_POLL_MS);
        return () => {
          if (timer) clearInterval(timer);
          if (stop) stop();
        };
      });
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "SSE stream of the whole deploy pipeline in one feed: live-tails the build container (git-clone then buildkit), then flushes each runtime step (Deploy/Run/Endpoint) log as it completes. Terminates when the Endpoint step reaches terminal status.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
