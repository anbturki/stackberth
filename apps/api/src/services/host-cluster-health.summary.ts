import type { CheckStatus } from "@aliturki/stackberth-common/constants";
import type { k8s } from "@aliturki/stackberth-core/clients";

// Pure grading of a live cluster snapshot, split from host-cluster-health
// .service so it carries no k8s-client or db graph: the service owns reaching
// the cluster, this owns judging what came back.
export type HealthCheckStatus = CheckStatus;

export type HealthCheck = {
  name: string;
  status: HealthCheckStatus;
  detail?: string;
};

export const HEALTH_CHECK_NAMES = {
  apiserver: "apiserver reachable",
  nodes: "nodes Ready",
  cilium: "Cilium healthy",
} as const;

// A node or CNI pod created this recently is still converging: kubelet has to
// register, Cilium has to land its agent, and only then does Ready flip. Keyed
// on the RESOURCE's own creationTimestamp, not the cluster's attach time - a
// worker added to a months-old cluster is just as much mid-join as one added
// during bringup, and a cluster-level warm-up window says nothing about it.
const JOIN_WINDOW_MS = 5 * 60 * 1000;

function withinJoinWindow(resource: {
  metadata?: { creationTimestamp?: Date | string };
}): boolean {
  const created = resource.metadata?.creationTimestamp;
  if (!created) return false;
  const ms = new Date(created).getTime();
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms < JOIN_WINDOW_MS;
}

function nameOf(resource: { metadata?: { name?: string } }): string {
  return resource.metadata?.name ?? "?";
}

export function summarizeNodes(nodes: k8s.V1Node[]): HealthCheck {
  if (nodes.length === 0) {
    return {
      name: HEALTH_CHECK_NAMES.nodes,
      status: "fail",
      detail: "no nodes registered",
    };
  }
  const notReady = nodes.filter((n) => !hasReadyCondition(n));
  if (notReady.length === 0) {
    return {
      name: HEALTH_CHECK_NAMES.nodes,
      status: "ok",
      detail: `${nodes.length}/${nodes.length} Ready`,
    };
  }
  const ready = nodes.length - notReady.length;
  // Any node NotReady past the join window is a real fault and outranks the
  // joiners: reporting "joining" while an old node is broken would hide it.
  const stuck = notReady.filter((n) => !withinJoinWindow(n));
  if (stuck.length > 0) {
    return {
      name: HEALTH_CHECK_NAMES.nodes,
      status: "fail",
      detail: `${ready}/${nodes.length} Ready (${stuck.map(nameOf).join(", ")} NotReady)`,
    };
  }
  return {
    name: HEALTH_CHECK_NAMES.nodes,
    status: "progressing",
    detail: `${ready}/${nodes.length} Ready (${notReady.map(nameOf).join(", ")} joining)`,
  };
}

export function summarizeCilium(
  pods: k8s.V1Pod[],
  rejected: boolean,
): HealthCheck {
  if (rejected) {
    return {
      name: HEALTH_CHECK_NAMES.cilium,
      status: "warn",
      detail: "could not list kube-system pods",
    };
  }
  if (pods.length === 0) {
    return {
      name: HEALTH_CHECK_NAMES.cilium,
      status: "fail",
      detail: "no cilium pods found (CNI install missing or label drifted)",
    };
  }
  const notReady = pods.filter((p) => !hasReadyCondition(p));
  if (notReady.length === 0) {
    return {
      name: HEALTH_CHECK_NAMES.cilium,
      status: "ok",
      detail: `${pods.length}/${pods.length} pods Ready`,
    };
  }
  const ready = pods.length - notReady.length;
  // The DaemonSet adds an agent pod per new node, so a fresh pod that has not
  // gone Ready yet is the join in progress, not a CNI fault.
  const stuck = notReady.filter((p) => !withinJoinWindow(p));
  return {
    name: HEALTH_CHECK_NAMES.cilium,
    status: stuck.length > 0 ? "fail" : "progressing",
    detail:
      stuck.length > 0
        ? `${ready}/${pods.length} pods Ready`
        : `${ready}/${pods.length} pods Ready (${notReady.length} starting)`,
  };
}

// Terminal phases belong to Helm hook/test Jobs, not to the addon's steady-state
// workload: the release label selects them too, so cert-manager's
// `startupapicheck` (Succeeded) and zot's `test-connection` (Failed) would each
// read as a never-Ready pod and fail a perfectly healthy addon.
const TERMINAL_POD_PHASES = ["Succeeded", "Failed"] as const;

function isTerminal(pod: k8s.V1Pod): boolean {
  const phase = pod.status?.phase;
  return TERMINAL_POD_PHASES.some((p) => p === phase);
}

// Why a pod is not Ready, in the words the operator needs to act: the container's
// waiting reason (CrashLoopBackOff, ImagePullBackOff, ...) beats the phase, which
// is only ever "Running" or "Pending" here and says nothing.
function unhealthyDetail(pod: k8s.V1Pod): string {
  const waiting = pod.status?.containerStatuses?.find(
    (c) => c.state?.waiting?.reason,
  );
  const reason = waiting?.state?.waiting?.reason ?? pod.status?.phase ?? "?";
  const restarts = pod.status?.containerStatuses?.[0]?.restartCount ?? 0;
  const suffix = restarts > 0 ? ` x${restarts}` : "";
  return `${nameOf(pod)}: ${reason}${suffix}`;
}

// Live workload health for one installed addon. The addon ROW saying "installed"
// only means the install Job reported success; it says nothing about whether the
// thing is still running. A required addon can be wedged (CrashLoopBackOff) for
// hours behind a green row, so grade the pods the release actually owns.
export function summarizeAddonWorkload(
  kind: string,
  pods: k8s.V1Pod[],
  rejected = false,
): HealthCheck {
  const name = `${kind} running`;
  if (rejected) {
    return { name, status: "warn", detail: "could not list its workloads" };
  }
  const live = pods.filter((p) => !isTerminal(p));
  if (live.length === 0) {
    return {
      name,
      status: "fail",
      detail: "installed, but no running workload found",
    };
  }
  const notReady = live.filter((p) => !hasReadyCondition(p));
  if (notReady.length === 0) {
    return {
      name,
      status: "ok",
      detail: `${live.length}/${live.length} pods Ready`,
    };
  }
  const ready = live.length - notReady.length;
  // A pod inside the join window is still starting (rollout, node join); past it
  // and still not Ready, it is a real fault.
  const stuck = notReady.filter((p) => !withinJoinWindow(p));
  if (stuck.length === 0) {
    return {
      name,
      status: "progressing",
      detail: `${ready}/${live.length} pods Ready (${notReady.length} starting)`,
    };
  }
  return {
    name,
    status: "fail",
    detail: `${ready}/${live.length} pods Ready (${stuck.map(unhealthyDetail).join(", ")})`,
  };
}

// Nodes and pods share the same Ready-condition shape (status.conditions[].
// type==="Ready" && status==="True").
function hasReadyCondition(resource: {
  status?: { conditions?: Array<{ type?: string; status?: string }> };
}): boolean {
  return (
    resource.status?.conditions?.some(
      (c) => c.type === "Ready" && c.status === "True",
    ) ?? false
  );
}
