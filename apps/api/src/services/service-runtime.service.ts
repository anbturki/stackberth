import {
  INSTANCE_PHASE,
  type InstancePhase,
  type ServiceRuntimeState,
} from "@aliturki/stackberth-common/constants";
import {
  BUILD_DEPLOY_EMISSION_FAILED_PREFIX,
  BUILD_JOB_STATUS,
  DEPLOY_STATUS,
  IN_FLIGHT_BUILD_JOB_STATUSES,
  type OrgId,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  projectsRepository,
  servicesRepository,
} from "@aliturki/stackberth-db";
import { NotFoundError } from "../lib/errors";
import { hostClientForOrg } from "../lib/host-cluster-registry";
import { resolveProductionEnvironmentForService } from "../lib/service-environment";
import { resolveDeployTarget } from "./deploy-target";

// A recent warning about the instance, product-phrased. The raw scheduler
// event carries node/pod/namespace/registry-host detail in its reason +
// message; only the mapped summary + timestamp cross to the tenant.
export type InstanceActivity = {
  at: string | null;
  summary: string;
};

export type ServiceInstanceSnapshot = {
  status: "no-instance" | "found";
  instanceId?: string;
  phase?: InstancePhase;
  // Instance-level health, collapsed from per-container detail (no raw k8s
  // container state/reason/message crosses the boundary).
  ready?: boolean;
  restarts?: number;
  reason?: string;
  activity?: InstanceActivity[];
};

// Product-vocabulary view of live usage: one entry per running instance.
// Maps the k8s-shaped PodUsage (podName) onto the tenant surface (instanceId).
export type ServiceInstanceUsage = {
  instanceId: string;
  containers: k8s.PodUsage["containers"];
};

// Resolve the production deploy target (client + namespace) for a service,
// org-scoped throughout. Shared by pod reads and the restart action.
async function resolveServiceDeployTarget(
  serviceId: string,
  orgId: OrgId,
): Promise<{
  client: k8s.K8sClient;
  namespace: string;
  slug: string;
}> {
  const service = await servicesRepository.getById(serviceId, orgId);
  if (!service) throw new NotFoundError("Service");
  const project = await projectsRepository.getById(service.projectId, orgId);
  if (!project) throw new NotFoundError("Project");
  const env = await resolveProductionEnvironmentForService(service);
  const target = await resolveDeployTarget({ orgId, project, env });
  return {
    client: target.client,
    namespace: target.namespace,
    slug: service.slug,
  };
}

async function findServicePod(
  serviceId: string,
  orgId: OrgId,
): Promise<{
  client: k8s.K8sClient;
  namespace: string;
  podName: string | null;
}> {
  const { client, namespace, slug } = await resolveServiceDeployTarget(
    serviceId,
    orgId,
  );
  const pods = await k8s.listNamespacedPods(client, namespace, {
    labelSelector: `app.kubernetes.io/name=${slug}`,
  });
  // Prefer Running; fall back to newest for surfacing error states.
  const running = pods.find((p) => p.status?.phase === "Running");
  const chosen =
    running ??
    pods
      .slice()
      .sort(
        (a, b) =>
          new Date(b.metadata?.creationTimestamp ?? 0).getTime() -
          new Date(a.metadata?.creationTimestamp ?? 0).getTime(),
      )[0];
  return {
    client,
    namespace,
    podName: chosen?.metadata?.name ?? null,
  };
}

// k8s container waiting/terminated reason -> tenant-facing health summary.
// Reasons are the kubelet/CRI strings (CrashLoopBackOff, ImagePullBackOff,
// CreateContainerConfigError, ... - see kubernetes.io Pod lifecycle + kubelet
// container reasons). Unmapped reasons collapse to a generic phrase so no raw
// k8s string ever reaches the tenant.
const INSTANCE_REASON_SUMMARY: Record<string, string> = {
  CrashLoopBackOff: "Repeatedly crashing on startup",
  ImagePullBackOff: "Image could not be pulled",
  ErrImagePull: "Image could not be pulled",
  ErrImageNeverPull: "Image not available",
  InvalidImageName: "Invalid image reference",
  CreateContainerConfigError: "Invalid start configuration",
  CreateContainerError: "Could not start",
  RunContainerError: "Could not start",
  ContainerCannotRun: "Could not start",
  OOMKilled: "Ran out of memory",
  Error: "Exited with an error",
  DeadlineExceeded: "Timed out",
  Evicted: "Stopped: host under resource pressure",
};

// k8s Warning-event reason -> tenant summary. Same rationale: the raw event
// message embeds node/pod/namespace/registry-host detail, so only the mapped
// phrase + timestamp cross the boundary; Normal lifecycle events are dropped.
const EVENT_REASON_SUMMARY: Record<string, string> = {
  BackOff: "Instance is restarting repeatedly",
  Unhealthy: "Health check is failing",
  Failed: "Instance failed to start",
  FailedScheduling: "Waiting for available capacity",
  FailedMount: "Storage could not be attached",
  FailedAttachVolume: "Storage could not be attached",
  FailedCreatePodSandBox: "Instance failed to start",
  NodeNotReady: "Temporarily unavailable",
  OOMKilling: "Instance ran out of memory",
  Evicted: "Instance evicted: host under resource pressure",
};

function summarizeInstanceReason(reason: string | undefined): string {
  if (!reason) return "Not healthy";
  return INSTANCE_REASON_SUMMARY[reason] ?? "Not healthy";
}

function summarizeEventReason(reason: string): string {
  return EVENT_REASON_SUMMARY[reason] ?? "Instance reported a warning";
}

// Scheduler pod phase (Pending/Running/Succeeded/Failed/Unknown, per the
// Kubernetes Pod lifecycle) -> tenant-facing instance phase. The raw phase
// never crosses the API boundary.
function toInstancePhase(phase: string | undefined): InstancePhase {
  switch (phase) {
    case "Running":
      return INSTANCE_PHASE.running;
    case "Pending":
      return INSTANCE_PHASE.starting;
    case "Failed":
      return INSTANCE_PHASE.failed;
    case "Succeeded":
      return INSTANCE_PHASE.stopped;
    default:
      return INSTANCE_PHASE.unknown;
  }
}

export type RuntimeState = ServiceRuntimeState;

export type RuntimeRollup = {
  state: RuntimeState;
  message: string | null;
};

// Live instance truth beats DB-tracked deploy/build state.
export function rollupRuntime(input: {
  pod: ServiceInstanceSnapshot | null;
  deploy: { status: string; statusMessage: string | null } | null;
  build: { status: string; statusMessage: string | null } | null;
}): RuntimeRollup {
  const { pod, deploy, build } = input;
  if (pod && pod.status === "found") {
    if (pod.phase === INSTANCE_PHASE.running) {
      // A still-serving previous version must not mask a failed latest deploy.
      if (pod.ready && deploy?.status === DEPLOY_STATUS.FAILED) {
        return {
          state: "deploy-failed",
          message: "Latest deployment failed - previous version still serving.",
        };
      }
      return pod.ready
        ? { state: "running", message: null }
        : {
            state: "starting",
            message: "Instance is running but not ready yet.",
          };
    }
    if (pod.phase === INSTANCE_PHASE.starting) {
      return pod.reason
        ? { state: "crashed", message: pod.reason }
        : { state: "starting", message: "Instance is starting." };
    }
    if (
      pod.phase === INSTANCE_PHASE.failed ||
      pod.phase === INSTANCE_PHASE.unknown
    ) {
      return {
        state: "crashed",
        message:
          pod.reason ??
          (pod.phase === INSTANCE_PHASE.failed
            ? "Instance stopped unexpectedly."
            : "Instance state unknown."),
      };
    }
    return { state: "starting", message: "Instance is starting." };
  }
  if (deploy) {
    if (
      deploy.status === DEPLOY_STATUS.PENDING ||
      deploy.status === DEPLOY_STATUS.SYNCING
    ) {
      return { state: "deploying", message: deploy.statusMessage };
    }
    // The deploy informer promotes to healthy/degraded/failed/idle off live
    // Deployment readiness, so these are cluster-backed even with no pod
    // snapshot - the apps list relies on this to skip per-app cluster calls.
    if (deploy.status === DEPLOY_STATUS.HEALTHY) {
      return { state: "running", message: null };
    }
    // Scaled to zero (KEDA) or asleep (kube-green): 0 pods on purpose, not a
    // fault. Honest neutral state instead of a misleading "running"/"deploying".
    if (deploy.status === DEPLOY_STATUS.IDLE) {
      return { state: "idle", message: null };
    }
    if (deploy.status === DEPLOY_STATUS.FAILED) {
      return { state: "deploy-failed", message: deploy.statusMessage };
    }
    if (deploy.status === DEPLOY_STATUS.DEGRADED) {
      return { state: "crashed", message: deploy.statusMessage };
    }
    // SUPERSEDED falls through to build/not-deployed below.
  }
  if (build) {
    if (
      build.status === BUILD_JOB_STATUS.FAILED ||
      build.status === BUILD_JOB_STATUS.CANCELLED
    ) {
      return { state: "build-failed", message: build.statusMessage };
    }
    if (
      build.status === BUILD_JOB_STATUS.SUCCEEDED &&
      build.statusMessage?.startsWith(BUILD_DEPLOY_EMISSION_FAILED_PREFIX)
    ) {
      return { state: "build-blocked", message: build.statusMessage };
    }
    const inFlight: readonly string[] = IN_FLIGHT_BUILD_JOB_STATUSES;
    if (
      build.status === BUILD_JOB_STATUS.QUEUED ||
      inFlight.includes(build.status)
    ) {
      return { state: "building", message: build.statusMessage };
    }
  }
  return { state: "not-deployed", message: null };
}

export const serviceRuntimeService = {
  async getInstanceSnapshot(
    serviceId: string,
    orgId: OrgId,
  ): Promise<ServiceInstanceSnapshot> {
    const { client, namespace, podName } = await findServicePod(
      serviceId,
      orgId,
    );
    if (!podName) return { status: "no-instance" };
    const pod = await client.core
      .readNamespacedPod({ name: podName, namespace })
      .catch(() => null);
    if (!pod) return { status: "no-instance" };
    const events = await k8s
      .listPodEvents(client, namespace, podName, { limit: 15 })
      .catch(() => []);
    const containers = pod.status?.containerStatuses ?? [];
    const ready = containers.length > 0 && containers.every((c) => c.ready);
    const restarts = containers.reduce((n, c) => n + (c.restartCount ?? 0), 0);
    const unhealthy = containers.find((c) => !c.ready);
    const rawReason =
      unhealthy?.state?.waiting?.reason ?? unhealthy?.state?.terminated?.reason;
    const activity = events
      .filter((e) => e.type === "Warning")
      .map((e) => ({
        at: e.lastTimestamp ?? e.firstTimestamp ?? null,
        summary: summarizeEventReason(e.reason),
      }));
    return {
      status: "found",
      instanceId: podName,
      phase: toInstancePhase(pod.status?.phase),
      ready,
      restarts,
      reason: ready ? undefined : summarizeInstanceReason(rawReason),
      activity,
    };
  },

  // Rolling restart: delete the service's pods; the owning Deployment recreates
  // them. Org-scoped via resolveServiceDeployTarget. No pods (not deployed yet)
  // is a no-op, not an error.
  async restart(
    serviceId: string,
    orgId: OrgId,
  ): Promise<{ restarted: boolean; podsDeleted: number }> {
    const { client, namespace, slug } = await resolveServiceDeployTarget(
      serviceId,
      orgId,
    );
    const pods = await k8s.listNamespacedPods(client, namespace, {
      labelSelector: `app.kubernetes.io/name=${slug}`,
    });
    let podsDeleted = 0;
    for (const pod of pods) {
      const name = pod.metadata?.name;
      if (!name) continue;
      await k8s.deleteNamespacedPod(client, namespace, name);
      podsDeleted += 1;
    }
    return { restarted: podsDeleted > 0, podsDeleted };
  },

  // Live CPU/memory usage for the service's running instances. available=false
  // means usage data isn't available yet (metrics pipeline absent or
  // unreachable on this cluster) - reported honestly, never faked as zeros.
  async getServiceMetrics(
    serviceId: string,
    orgId: OrgId,
  ): Promise<{ available: boolean; instances: ServiceInstanceUsage[] }> {
    const { client, namespace, slug } = await resolveServiceDeployTarget(
      serviceId,
      orgId,
    );
    try {
      const pods = await k8s.readPodMetrics(client, namespace, {
        labelSelector: `app.kubernetes.io/name=${slug}`,
      });
      return {
        available: true,
        instances: pods.map((p) => ({
          instanceId: p.podName,
          containers: p.containers,
        })),
      };
    } catch {
      return { available: false, instances: [] };
    }
  },

  async resolvePodForLogs(
    serviceId: string,
    orgId: OrgId,
  ): Promise<{ namespace: string; podName: string; container: string } | null> {
    const { client, namespace, podName } = await findServicePod(
      serviceId,
      orgId,
    );
    if (!podName) return null;
    // Prefer the service's slug as container name; fall back to first.
    const pod = await client.core
      .readNamespacedPod({ name: podName, namespace })
      .catch(() => null);
    if (!pod) return null;
    const containers = pod.spec?.containers ?? [];
    if (containers.length === 0) return null;
    const service = await servicesRepository.getById(serviceId, orgId);
    const preferredName = service?.slug;
    const container =
      containers.find((c) => c.name === preferredName)?.name ??
      containers[0]?.name;
    if (!container) return null;
    return { namespace, podName, container };
  },

  async tailServiceLogs(
    serviceId: string,
    orgId: OrgId,
    opts: { tailLines?: number } = {},
  ): Promise<{ logs: string } | null> {
    const target = await this.resolvePodForLogs(serviceId, orgId);
    if (!target) return null;
    const { client } = await hostClientForOrg(orgId);
    const logs = await k8s.readPodLogTail(
      client,
      target.namespace,
      target.podName,
      target.container,
      { tailLines: opts.tailLines },
    );
    return { logs };
  },
};
