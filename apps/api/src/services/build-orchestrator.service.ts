import { config } from "@aliturki/stackberth-common/config";
import {
  archiveFormatFromFileName,
  BUILD_DEPLOY_EMISSION_FAILED_PREFIX,
  BUILD_JOB_STATUS,
  BUILD_STEP_STATUS,
  type BuildJobStatus,
  DEPLOY_STEP_ORDINAL,
  type DeployTrigger,
  type OrgId,
  SERVICE_ENV_VAR_SCOPE,
  SOURCE_KIND,
  TERMINAL_BUILD_JOB_STATUSES,
} from "@aliturki/stackberth-common/schemas";
import {
  github,
  k8s,
  registry,
  sourceStore,
} from "@aliturki/stackberth-core/clients";
import {
  ADVISORY_LOCK_KEYS,
  type BuildJobRow,
  buildJobsRepository,
  buildStepsRepository,
  decryptValue,
  serviceEnvVarsRepository,
  servicesRepository,
  unwrapOrgDek,
  withAdvisoryLock,
  withAdvisoryXactLock,
} from "@aliturki/stackberth-db";
import { ConflictError, errorMessage, NotFoundError } from "../lib/errors";
import { toTenantFailureMessage } from "../lib/failure-message";
import {
  type HostClusterK8sClient,
  hostClientForOrg,
} from "../lib/host-cluster-registry";
import { resolveProductionEnvironmentForService } from "../lib/service-environment";
import { ZOT_NAMESPACE } from "./addons/zot-service";
import { resolveRegistryForOrg } from "./registry";
import { serviceDeployService } from "./service-deploy.service";

const WORKER_TICK_MS = 2_000;
const STATUS_WATCHER_TICK_MS = 5_000;
// Matches the GitHub App installation token TTL (1h).
const BUILD_TOKEN_TTL_SECONDS = 60 * 60;
// Presigned GET URL for the uploaded archive. Issued at spawn time and
// consumed by the fetch-source initContainer; generous TTL covers cold
// image pulls + node scheduling before the init runs.
const BUILD_FETCH_URL_TTL_SECONDS = 60 * 60;

let workerTimer: ReturnType<typeof setInterval> | null = null;
let statusTimer: ReturnType<typeof setInterval> | null = null;

// (hostClusterId, namespace) pairs whose primitives (ns/quota/limits/
// PriorityClass/sysctl DaemonSet) this process has already SSA-applied. SSA is
// idempotent, so this only avoids redundant calls per build; a failed ensure is
// not cached and retries on the next build. Keyed by cluster because the same
// build namespace now exists on every tenant's host cluster.
const ensuredBuildNamespaces = new Set<string>();

async function ensureBuildPrimitivesOnce(
  client: HostClusterK8sClient,
  hostClusterId: string,
  namespace: string,
): Promise<void> {
  const cacheKey = `${hostClusterId}/${namespace}`;
  if (ensuredBuildNamespaces.has(cacheKey)) return;
  await k8s.ensureBuildPrimitives(client, {
    namespace,
    priorityClassName: config.BUILD_PRIORITY_CLASS,
    memoryRequest: config.BUILD_MEMORY_REQUEST,
    memoryLimit: config.BUILD_MEMORY_LIMIT,
    maxConcurrentBuilds: config.MAX_CONCURRENT_BUILDS,
    registryNamespace: ZOT_NAMESPACE,
  });
  ensuredBuildNamespaces.add(cacheKey);
}

export function startBuildOrchestrator(): void {
  if (workerTimer || statusTimer) return; // idempotent
  workerTimer = setInterval(() => void workerTick(), WORKER_TICK_MS);
  statusTimer = setInterval(
    () => void statusWatcherTick(),
    STATUS_WATCHER_TICK_MS,
  );
}

export function stopBuildOrchestrator(): void {
  if (workerTimer) clearInterval(workerTimer);
  if (statusTimer) clearInterval(statusTimer);
  workerTimer = null;
  statusTimer = null;
}

async function workerTick(): Promise<void> {
  try {
    // Transaction-scoped: the critical section is the claim, which is pure DB
    // work (spawnJob below is deliberately fire-and-forget and runs after).
    // A session-scoped lock here strands the queue forever if the container is
    // suspended mid-tick, because the release never runs - which is exactly how
    // builds got stuck in `queued` with no Job created.
    await withAdvisoryXactLock(
      ADVISORY_LOCK_KEYS.BUILD_ORCHESTRATOR,
      async () => {
        const inFlight = await buildJobsRepository.countInFlight();
        const slots = config.MAX_CONCURRENT_BUILDS - inFlight;
        if (slots <= 0) return;
        const claimed = await buildJobsRepository.claimQueuedBatch(slots);
        for (const row of claimed) {
          spawnJob(row).catch((err: unknown) => {
            console.error(
              "[build-orchestrator] spawn failed",
              { buildId: row.id },
              errorMessage(err),
            );
            return markFailed(
              row.id,
              toTenantFailureMessage(errorMessage(err)),
            );
          });
        }
      },
    );
  } catch (err) {
    console.error("[build-orchestrator] worker tick failed", err);
  }
}

const BUILD_SCOPES = new Set<string>([
  SERVICE_ENV_VAR_SCOPE.BUILD,
  SERVICE_ENV_VAR_SCOPE.BOTH,
]);

async function fetchBuildArgs(
  serviceId: string,
  orgId: OrgId,
  environmentId: string,
): Promise<Record<string, string>> {
  const rows = await serviceEnvVarsRepository.listForService(
    serviceId,
    orgId,
    environmentId,
  );
  const buildRows = rows.filter((r) => BUILD_SCOPES.has(r.scope));
  if (buildRows.length === 0) return {};
  const dek = await unwrapOrgDek(orgId);
  const out: Record<string, string> = {};
  for (const r of buildRows) {
    out[r.key] = await decryptValue(dek, r.valueCt, {
      orgId,
      serviceId: r.serviceId,
      environmentId: r.environmentId,
      key: r.key,
    });
  }
  return out;
}

async function spawnJob(row: BuildJobRow): Promise<void> {
  const service = await servicesRepository.getById(
    row.serviceId,
    row.organizationId as OrgId,
  );
  if (!service) {
    await markFailed(row.id, "The service no longer exists.");
    return;
  }

  // cuid2 instead of slug keeps image refs stable across org rename. Git
  // tags by commit SHA; upload has no SHA, so the version is the build id
  // (buildVersion) - must match transitionTerminal's success imageRef.
  const orgScope = row.organizationId;
  const reg = await resolveRegistryForOrg(row.organizationId as OrgId);
  // Push + cache go to the in-cluster endpoint (bypasses the CF edge 100MB
  // body cap); the deploy-time imageRef stays on the public host
  // (transitionTerminal). Same zot repo, different endpoint.
  const pushHost = reg.internalRegistryHost;
  const registryRef = buildRegistryRef(
    pushHost,
    orgScope,
    service.id,
    buildVersion(row),
  );
  const cacheRef = buildRegistryCacheRef(pushHost, orgScope, service.id);

  const ns = config.BUILD_NAMESPACE;
  const secretName = buildK8sName(row.id);
  const jobName = buildK8sName(row.id);

  const envBuildArgs = await fetchBuildArgs(
    service.id,
    row.organizationId as OrgId,
    row.environmentId,
  );
  const mergedArgs: Record<string, string> = {
    ...envBuildArgs,
    ...(row.buildArgs ?? {}),
  };
  const buildCommon = {
    jobName,
    namespace: ns,
    serviceId: service.id,
    buildJobId: row.id,
    dockerfilePath: row.dockerfilePath,
    buildContext: row.buildContext,
    buildArgs: Object.keys(mergedArgs).length > 0 ? mergedArgs : undefined,
    registryRef,
    registryCacheRef: cacheRef,
    buildSecretName: secretName,
    buildkitImage: config.BUILDKIT_IMAGE,
    priorityClassName: config.BUILD_PRIORITY_CLASS || undefined,
    memoryRequest: config.BUILD_MEMORY_REQUEST,
    memoryLimit: config.BUILD_MEMORY_LIMIT,
  };

  // The source half (credential + init container) differs by kind; each
  // branch fails closed on missing inputs and produces a concrete job input.
  let secretSource: { gitToken?: string; fetchUrl?: string };
  let jobInput: k8s.BuildKitJobInput;
  if (row.sourceKind === SOURCE_KIND.UPLOAD) {
    if (!row.archiveKey) {
      await markFailed(row.id, "The uploaded source could not be found.");
      return;
    }
    const archiveFormat = archiveFormatFromFileName(row.archiveKey);
    if (!archiveFormat) {
      await markFailed(row.id, "The uploaded source is invalid.");
      return;
    }
    const store = sourceStore.createSourceArchiveStore();
    const fetchUrl = await store.issueFetchUrl({
      key: row.archiveKey,
      expiresSeconds: BUILD_FETCH_URL_TTL_SECONDS,
    });
    secretSource = { fetchUrl };
    jobInput = {
      ...buildCommon,
      sourceKind: SOURCE_KIND.UPLOAD,
      archiveFormat,
      fetchSourceImage: config.FETCH_SOURCE_IMAGE,
    };
  } else {
    if (!service.repoFullName || !service.installationId) {
      await markFailed(row.id, "Connect a repository before building.");
      return;
    }
    if (!row.commitSha || !row.branch) {
      await markFailed(row.id, "No commit found to build.");
      return;
    }
    secretSource = {
      gitToken: await issueGitToken(
        service.installationId,
        service.repoFullName,
      ),
    };
    jobInput = {
      ...buildCommon,
      sourceKind: SOURCE_KIND.GIT,
      repoFullName: service.repoFullName,
      branch: row.branch,
      commitSha: row.commitSha,
      gitCloneImage: config.GIT_CLONE_IMAGE,
    };
  }

  const { token: pushToken } = await registry.issueRegistryToken(
    {
      subject: `build:${row.id}`,
      access: [
        {
          type: "repository",
          name: `${orgScope}/${service.id}`,
          actions: ["push", "pull"],
        },
        // zot requires a separate access entry for the cache repo.
        {
          type: "repository",
          name: `${orgScope}/${service.id}/cache`,
          actions: ["push", "pull"],
        },
      ],
      ttlSeconds: BUILD_TOKEN_TTL_SECONDS,
    },
    reg.signer,
  );
  const dockerConfig = registry.dockerConfigJsonForRegistry(
    pushHost,
    pushToken,
  );

  const { client, hostClusterId } = await hostClientForOrg(row.organizationId);
  await ensureBuildPrimitivesOnce(client, hostClusterId, ns);
  await k8s.createBuildSecret(client, {
    name: secretName,
    namespace: ns,
    dockerConfigJson: dockerConfig,
    ...secretSource,
  });
  await k8s.createBuildJob(client, ns, k8s.buildBuildkitJob(jobInput));

  await buildJobsRepository.markStatus(row.id, {
    k8sJobName: jobName,
    k8sNamespace: ns,
  });
}

async function statusWatcherTick(): Promise<void> {
  try {
    // Session-scoped is correct here: reconcileRow does k8s network I/O per
    // build, which must not run inside an open transaction. Its own key, so a
    // stranded watcher lock can never block the claim loop.
    await withAdvisoryLock(
      ADVISORY_LOCK_KEYS.BUILD_STATUS_WATCHER,
      async () => {
        const inFlight = await buildJobsRepository.listInFlight();
        for (const row of inFlight) {
          try {
            await reconcileRow(row);
          } catch (err) {
            console.error("[build-orchestrator] reconcile failed", row.id, err);
          }
        }
      },
    );
  } catch (err) {
    console.error("[build-orchestrator] status watcher tick failed", err);
  }
}

async function reconcileRow(row: BuildJobRow): Promise<void> {
  if (!row.k8sJobName || !row.k8sNamespace) return;
  const { client } = await hostClientForOrg(row.organizationId);
  const pod = await k8s.getBuildJobPod(
    client,
    row.k8sNamespace,
    row.k8sJobName,
  );
  if (!pod) {
    await reconcileMissingPod(client, row);
    return;
  }

  const initStatuses = pod.status?.initContainerStatuses ?? [];
  const initDone = initStatuses[0]?.state?.terminated?.exitCode === 0;
  const containerStatuses = pod.status?.containerStatuses ?? [];
  const mainStatus = containerStatuses[0]?.state;

  // Capture logs before marking terminal so step rows have them when the UI fetches.
  await captureContainerLogs(
    client,
    row,
    pod.metadata?.name ?? null,
    initStatuses,
    containerStatuses,
  );

  if (mainStatus?.terminated) {
    const exit = mainStatus.terminated.exitCode;
    if (exit === 0) {
      await transitionTerminal(row, BUILD_JOB_STATUS.SUCCEEDED, null);
      return;
    }
    // BuildKit issues build + push + cache-export as one buildctl invocation
    // and exits non-zero if any of them fail. A cache-export-only failure
    // still leaves a fully-pushed, deployable image in the registry, so we
    // shouldn't mark the build FAILED (which would block the deploy step
    // and leave the previous Pod silently serving stale code). Re-classify
    // those as SUCCEEDED + a warning statusMessage; everything else stays
    // FAILED.
    const outcome = await classifyBuildkitFailure(row);
    if (outcome.kind === "succeeded-cache-only-failure") {
      await transitionTerminal(
        row,
        BUILD_JOB_STATUS.SUCCEEDED,
        outcome.message,
      );
    } else {
      // outcome.reason is the BuildKit "failed to solve" content error (the
      // useful Dockerfile feedback we keep). The fallback drops the raw k8s
      // container terminated.reason (OOMKilled/Error/...) - exit code only.
      await transitionTerminal(
        row,
        BUILD_JOB_STATUS.FAILED,
        outcome.reason ?? `Build failed (exit code ${exit}).`,
      );
    }
    return;
  }

  if (pod.status?.phase === "Failed") {
    // Raw pod failure reason/message is k8s infra detail, not build content:
    // log it for operators, hand the tenant a product phrase.
    const rawPodFailure =
      pod.status.reason ?? pod.status.message ?? "pod failed";
    console.error(
      "[build-orchestrator] build pod failed",
      { buildId: row.id },
      rawPodFailure,
    );
    await transitionTerminal(
      row,
      BUILD_JOB_STATUS.FAILED,
      toTenantFailureMessage(rawPodFailure),
    );
    return;
  }

  const desired: BuildJobStatus = initDone
    ? BUILD_JOB_STATUS.BUILDING
    : BUILD_JOB_STATUS.CLONING;
  if (row.status !== desired) {
    await buildJobsRepository.markStatus(row.id, { status: desired });
  }
}

// The build Pod is gone. Normally a reconcile tick observes the container's
// terminal state (and captures its logs) while the Pod still exists; if that
// window is missed - an orchestrator gap, or the Job's ttlSecondsAfterFinished
// reclaiming Pod + Job - the build would otherwise loop here forever, never
// reaching a terminal status. Recover the outcome from the Job's status
// counters while the Job row survives; if the Job itself is gone we can't
// recover it, so fail closed with a clear reason rather than leaving it stuck.
// Logs are unrecoverable either way (Part B of the stream route says so).
// Pure decision for a pod-less build: given the Job outcome recovered from
// its status counters (or null = Job itself reclaimed), what terminal
// transition should the build take? null return = leave in-flight (the Job
// exists but hasn't recorded an outcome yet - the Pod is just momentarily
// absent between creation and scheduling). Extracted for the smoke.
export function decideMissingPodTransition(job: k8s.JobOutcome | null): {
  status: typeof BUILD_JOB_STATUS.SUCCEEDED | typeof BUILD_JOB_STATUS.FAILED;
  message: string | null;
} | null {
  if (job?.outcome === "succeeded") {
    return { status: BUILD_JOB_STATUS.SUCCEEDED, message: null };
  }
  if (job?.outcome === "failed") {
    return {
      status: BUILD_JOB_STATUS.FAILED,
      message:
        "Build failed; its logs were reclaimed before they could be captured.",
    };
  }
  if (!job) {
    return {
      status: BUILD_JOB_STATUS.FAILED,
      message:
        "Build could not be completed: its workload was reclaimed before finishing.",
    };
  }
  return null;
}

async function reconcileMissingPod(
  client: HostClusterK8sClient,
  row: BuildJobRow,
): Promise<void> {
  if (!row.k8sJobName || !row.k8sNamespace) return;
  const job = await k8s.getBuildJobOutcome(
    client,
    row.k8sNamespace,
    row.k8sJobName,
  );
  const decision = decideMissingPodTransition(job);
  if (decision) {
    await transitionTerminal(row, decision.status, decision.message);
  }
}

type BuildkitOutcome =
  | { kind: "succeeded-cache-only-failure"; message: string }
  | { kind: "failed"; reason: string | null };

// Decide whether a non-zero buildctl exit code represents a genuine build
// failure (no usable image) or only a cache-export failure (image was
// pushed successfully, cache index ended up corrupt). Reads the captured
// buildkit step log and looks for two signals:
//
//   1. A "pushing layers ... done" line, which BuildKit emits when the
//      --output=type=image,push=true step completes. Presence means the
//      image is in the registry.
//   2. An error message that explicitly mentions cache export, e.g.
//      "exporting cache to registry" or "cache export". Presence means
//      the failure was on the cache side, not the image side.
//
// Both must be present to re-classify; otherwise we conservatively keep
// the build FAILED. We could parse BuildKit's machine-readable progress
// output instead, but that would mean changing the script to capture
// progress separately - not worth it before we have a second failure
// pattern to support.
async function classifyBuildkitFailure(
  row: BuildJobRow,
): Promise<BuildkitOutcome> {
  const steps = await buildStepsRepository.listByBuild(row.id);
  const buildStepRow = steps.find((s) => s.ordinal === 2);
  const log = buildStepRow?.logBytes;
  if (!log) return { kind: "failed", reason: null };

  // BuildKit prints `#<n> pushing layers <dur>s done` as a duration line
  // even when the step is later CANCELED, so the duration line alone is
  // not proof of success. The export-to-image step is considered succeeded
  // only when it terminates with `#<n> DONE` AND is not later CANCELED or
  // ERROR'd, AND the terminal `error: failed to solve` (if present) is
  // specifically about cache, not blob writes.
  const exporterCanceledOrErrored =
    /#\d+ CANCELED/.test(log) || /#\d+ ERROR:/.test(log);
  const terminalError = log.match(/error: failed to solve: (.+)/);
  const terminalIsCacheOnly =
    terminalError?.[1] !== undefined &&
    /\/cache\/(blobs|manifests)\//.test(terminalError[1]) &&
    !/exporting to image/.test(terminalError[1]);
  const cacheBlockPresent =
    /exporting cache to registry/.test(log) ||
    /cache export/.test(log) ||
    /export cache/.test(log);

  if (cacheBlockPresent && !exporterCanceledOrErrored && terminalIsCacheOnly) {
    return {
      kind: "succeeded-cache-only-failure",
      message:
        "Image pushed successfully; cache export failed. Deploy proceeded with the pushed image.",
    };
  }
  return { kind: "failed", reason: extractBuildFailureReason(log) };
}

// Transient retried errors (lowercase, followed by "retrying in Ns") match
// neither terminal pattern, so a recovered build never surfaces a stale error.
export function extractBuildFailureReason(log: string): string | null {
  const solve = log.match(/error: failed to solve: (.+)/);
  if (solve?.[1]) return cleanFailureReason(solve[1]);
  const vertexErrors = [...log.matchAll(/#\d+ ERROR: (.+)/g)];
  const last = vertexErrors.at(-1)?.[1];
  return last ? cleanFailureReason(last) : null;
}

const MAX_FAILURE_REASON_LEN = 300;

function cleanFailureReason(raw: string): string {
  const oneLine = raw
    .replace(/<html>.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return oneLine.length > MAX_FAILURE_REASON_LEN
    ? `${oneLine.slice(0, MAX_FAILURE_REASON_LEN - 3)}...`
    : oneLine;
}

async function captureContainerLogs(
  client: HostClusterK8sClient,
  row: BuildJobRow,
  podName: string | null,
  initStatuses: Array<{ name?: string; state?: { terminated?: unknown } }>,
  containerStatuses: Array<{ name?: string; state?: { terminated?: unknown } }>,
): Promise<void> {
  if (!podName || !row.k8sNamespace) return;
  const initTerminated = Boolean(initStatuses[0]?.state?.terminated);
  const mainTerminated = Boolean(containerStatuses[0]?.state?.terminated);
  if (!initTerminated && !mainTerminated) return;

  const steps = await buildStepsRepository.listByBuild(row.id);
  const cloneStep = steps.find((s) => s.ordinal === 1);
  const buildStep = steps.find((s) => s.ordinal === 2);
  const pushStep = steps.find((s) => s.ordinal === 3);

  if (initTerminated && cloneStep && cloneStep.logBytes == null) {
    const initContainerName =
      row.sourceKind === SOURCE_KIND.UPLOAD ? "fetch-source" : "git-clone";
    const log = await k8s
      .readPodLogTail(client, row.k8sNamespace, podName, initContainerName, {
        tailLines: 5000,
      })
      .catch(() => null);
    if (log != null) {
      await buildStepsRepository.setLogIfEmpty(cloneStep.id, log);
    }
  }

  if (mainTerminated && buildStep && buildStep.logBytes == null) {
    const log = await k8s
      .readPodLogTail(client, row.k8sNamespace, podName, "buildkit", {
        tailLines: 5000,
      })
      .catch(() => null);
    if (log != null) {
      await buildStepsRepository.setLogIfEmpty(buildStep.id, log);
      if (pushStep && pushStep.logBytes == null) {
        await buildStepsRepository.setLogIfEmpty(
          pushStep.id,
          "See the Build step - BuildKit emits build + push as one stream in v1.",
        );
      }
    }
  }
}

async function transitionTerminal(
  row: BuildJobRow,
  status: typeof BUILD_JOB_STATUS.SUCCEEDED | typeof BUILD_JOB_STATUS.FAILED,
  message: string | null,
): Promise<void> {
  const imageRef =
    status === BUILD_JOB_STATUS.SUCCEEDED
      ? buildRegistryRef(
          (await resolveRegistryForOrg(row.organizationId as OrgId))
            .registryHost,
          row.organizationId,
          row.serviceId,
          buildVersion(row),
        )
      : null;
  await buildJobsRepository.markStatus(row.id, {
    status,
    statusMessage: message,
    finishedAt: new Date(),
    ...(imageRef ? { imageRef } : {}),
  });
  // No owner-ref cascade from Job to Secret; early delete avoids waiting for ttlSecondsAfterFinished.
  const { client } = await hostClientForOrg(row.organizationId);
  await k8s
    .deleteBuildSecret(
      client,
      row.k8sNamespace ?? config.BUILD_NAMESPACE,
      buildK8sName(row.id),
    )
    .catch((err: unknown) =>
      console.warn(
        "[build-orchestrator] deleteBuildSecret failed",
        row.id,
        errorMessage(err),
      ),
    );

  if (status === BUILD_JOB_STATUS.SUCCEEDED && imageRef) {
    await buildStepsRepository
      .setStepStatus(row.id, DEPLOY_STEP_ORDINAL, BUILD_STEP_STATUS.RUNNING)
      .catch((markErr) =>
        console.warn(
          "[build-orchestrator] failed to mark deploy step running",
          row.id,
          errorMessage(markErr),
        ),
      );
    try {
      await servicesRepository.setImageRef(row.serviceId, imageRef);
      await serviceDeployService.create(
        row.organizationId as OrgId,
        row.serviceId,
        {
          commitSha: row.commitSha ?? undefined,
          commitMessage: row.commitMessage ?? undefined,
          commitAuthorLogin: row.commitAuthorLogin ?? undefined,
          triggeredBy: row.triggeredBy as DeployTrigger,
          buildJobId: row.id,
        },
      );
    } catch (err) {
      const reason = errorMessage(err);
      console.error(
        "[build-orchestrator] deploy emission failed after successful build",
        { buildId: row.id, serviceId: row.serviceId },
        errorMessage(err),
      );
      await buildStepsRepository
        .setStepStatus(
          row.id,
          DEPLOY_STEP_ORDINAL,
          BUILD_STEP_STATUS.FAILED,
          toTenantFailureMessage(reason),
        )
        .catch(() => {});
      try {
        // Keep the sentinel prefix (the runtime rollup matches it to surface
        // "build-blocked"); drop the raw reason - it is already in the log above.
        await buildJobsRepository.updateStatusMessage(
          row.id,
          `${BUILD_DEPLOY_EMISSION_FAILED_PREFIX}. Try deploying again.`,
        );
      } catch (updateErr) {
        console.warn(
          "[build-orchestrator] failed to record deploy-failure on build_job",
          row.id,
          errorMessage(updateErr),
        );
      }
    }
  }
}

export const buildOrchestratorService = {
  async enqueue(
    orgId: OrgId,
    serviceId: string,
    input: {
      commitSha?: string | null;
      commitMessage?: string | null;
      commitAuthorLogin?: string | null;
      branch?: string | null;
      triggeredBy: DeployTrigger;
    },
  ): Promise<BuildJobRow> {
    const service = await servicesRepository.getById(serviceId, orgId);
    if (!service) throw new NotFoundError("Service");
    if (service.deletedAt) {
      throw new ConflictError(
        "Service is archived; unarchive before queuing builds",
        "service.archived",
      );
    }
    if (service.sourceKind === SOURCE_KIND.UPLOAD) {
      if (!service.archiveKey) {
        throw new ConflictError(
          "Service has no uploaded source",
          "service.no_source",
        );
      }
    } else if (!service.repoFullName || !service.installationId) {
      throw new ConflictError(
        "Service is not connected to a repository",
        "service.no_repo",
      );
    }

    const superseded =
      await buildJobsRepository.supersedeQueuedForService(serviceId);
    for (const old of superseded) {
      await bestEffortDeleteJob(old, "delete superseded Job failed");
    }

    const productionEnv = await resolveProductionEnvironmentForService(service);
    const isUpload = service.sourceKind === SOURCE_KIND.UPLOAD;

    return buildJobsRepository.enqueue({
      organizationId: orgId,
      serviceId,
      environmentId: productionEnv.id,
      sourceKind: service.sourceKind,
      archiveKey: service.archiveKey ?? null,
      commitSha: isUpload ? null : (input.commitSha ?? null),
      commitMessage: input.commitMessage ?? null,
      commitAuthorLogin: input.commitAuthorLogin ?? null,
      branch: isUpload ? null : (input.branch ?? null),
      dockerfilePath: service.dockerfilePath,
      buildContext: service.buildContext,
      buildArgs: null,
      triggeredBy: input.triggeredBy,
    });
  },

  async cancelAllForService(serviceId: string): Promise<void> {
    const superseded =
      await buildJobsRepository.supersedeQueuedForService(serviceId);
    for (const row of superseded) {
      await bestEffortDeleteJob(row, "cancelAllForService: delete Job failed");
    }
  },

  async cancel(orgId: OrgId, buildJobId: string): Promise<BuildJobRow> {
    const row = await buildJobsRepository.getById(buildJobId, orgId);
    if (!row) throw new NotFoundError("Build");
    if (isTerminal(row.status as BuildJobStatus)) return row;
    await bestEffortDeleteJob(row, "delete on cancel failed");
    const updated = await buildJobsRepository.markStatus(buildJobId, {
      status: BUILD_JOB_STATUS.CANCELLED,
      statusMessage: "cancelled by user",
      finishedAt: new Date(),
    });
    return updated ?? row;
  },
};

const TERMINAL_STATUSES = new Set<string>(TERMINAL_BUILD_JOB_STATUSES);
function isTerminal(s: BuildJobStatus): boolean {
  return TERMINAL_STATUSES.has(s);
}

function buildK8sName(buildJobId: string): string {
  return `build-${buildJobId}`;
}

// Git builds tag by commit SHA; upload builds have no SHA, so the tag is
// the build id. Used for both the push ref (spawnJob) and the success
// imageRef (transitionTerminal) - they must agree.
function buildVersion(row: BuildJobRow): string {
  return row.commitSha ?? row.id;
}

function buildRegistryRef(
  registryHost: string,
  orgScope: string,
  serviceId: string,
  version: string,
): string {
  return `${registryHost}/${orgScope}/${serviceId}:${version}`;
}

function buildRegistryCacheRef(
  registryHost: string,
  orgScope: string,
  serviceId: string,
): string {
  return `${registryHost}/${orgScope}/${serviceId}/cache`;
}

// Tenant code runs next to this token, so it covers one repository, read-only.
async function issueGitToken(
  installationId: number,
  repoFullName: string,
): Promise<string> {
  const o = github.octokitForInstallation(installationId);
  const repo = repoFullName.slice(repoFullName.indexOf("/") + 1);
  const auth = (await o.auth({
    type: "installation",
    repositoryNames: [repo],
    permissions: { contents: "read" },
  })) as { token: string };
  return auth.token;
}

async function markFailed(buildJobId: string, message: string): Promise<void> {
  await buildJobsRepository.markStatus(buildJobId, {
    status: BUILD_JOB_STATUS.FAILED,
    statusMessage: message,
    finishedAt: new Date(),
  });
}

async function bestEffortDeleteJob(
  row: BuildJobRow,
  context: string,
): Promise<void> {
  if (!row.k8sJobName || !row.k8sNamespace) return;
  const { client } = await hostClientForOrg(row.organizationId);
  await k8s
    .deleteBuildJob(client, row.k8sNamespace, row.k8sJobName)
    .catch((err: unknown) =>
      console.warn(
        `[build-orchestrator] ${context}`,
        row.id,
        errorMessage(err),
      ),
    );
}
