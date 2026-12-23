import {
  ADDON_STATE,
  CHECK_STATUS,
  CLUSTER_REACH_MODE,
  CLUSTER_REACH_MODE_LABELS,
  DOCTOR_CATEGORY,
  type DoctorCategory,
  type HostClusterAddonKind,
  type RegistryMode,
  requiredHostClusterAddons,
} from "@aliturki/stackberth-common/constants";
import {
  CLUSTER_NODE_JOIN_STATE,
  CLUSTER_NODE_ROLE,
} from "@aliturki/stackberth-common/schemas";
import {
  type ClusterNodeRow,
  clusterNodesRepository,
  type HostClusterRow,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import {
  getHostClusterRegistry,
  type HostClusterK8sClient,
} from "../lib/host-cluster-registry";
import { withTimeout } from "../lib/with-timeout";
import { hostClusterAddonService } from "./host-cluster-addon.service";
import {
  APISERVER_TIMEOUT_MS,
  type HealthCheck,
  type HealthCheckStatus,
} from "./host-cluster-health.service";
import { summarizeAddonWorkload } from "./host-cluster-health.summary";
import { tunnelPlatformConfigured } from "./host-cluster-tunnel.service";

// The check builders behind the doctor report, split from host-cluster-doctor
// .service so the service file carries only diagnose + remediate orchestration.

// A doctor check is a health check tagged with its category plus an optional
// operator-facing remediation hint. Remediation is capability-phrased (never
// the underlying env-var / secret-store name - those go to server logs only,
// per the no-infra-leak rule).
export type DoctorCheck = HealthCheck & {
  category: DoctorCategory;
  remediation?: string;
};

const AGENT_JOIN_CHECK_NAME = "agents joined";

// A worker whose k3s-agent cannot reach the server never becomes a K8s node,
// and join.sh stays blocked inside `systemctl start k3s-agent` (which only
// returns once the agent has registered), so the attempt posts neither a
// stage-end nor an error bootstrap event. Age in 'joining' is what separates a
// wedged join from a merely slow one.
const STUCK_AGENT_MS = 10 * 60_000;

export async function agentJoinChecks(
  hostClusterId: string,
): Promise<DoctorCheck[]> {
  let agents: ClusterNodeRow[];
  try {
    const nodes = await clusterNodesRepository.listByHostCluster(hostClusterId);
    agents = nodes.filter((n) => n.role === CLUSTER_NODE_ROLE.agent);
  } catch (err) {
    console.warn(
      "[host-cluster-doctor] node inventory read failed",
      { hostClusterId },
      errorMessage(err),
    );
    return [
      {
        category: DOCTOR_CATEGORY.reach,
        name: AGENT_JOIN_CHECK_NAME,
        status: CHECK_STATUS.warn,
        detail: "could not read the node inventory",
      },
    ];
  }

  if (agents.length === 0) return [];

  const now = Date.now();
  const joining = agents.filter(
    (n) => n.joinState === CLUSTER_NODE_JOIN_STATE.joining,
  );
  const stuck = joining.filter(
    (n) => now - n.createdAt.getTime() > STUCK_AGENT_MS,
  );

  if (stuck.length > 0) {
    return [
      {
        category: DOCTOR_CATEGORY.reach,
        name: AGENT_JOIN_CHECK_NAME,
        status: CHECK_STATUS.warn,
        detail: `never finished joining: ${hostnames(stuck)}`,
        remediation:
          "Re-run the join command on those workers - it reconciles the address they join against.",
      },
    ];
  }

  if (joining.length > 0) {
    return [
      {
        category: DOCTOR_CATEGORY.reach,
        name: AGENT_JOIN_CHECK_NAME,
        status: CHECK_STATUS.progressing,
        detail: `${agents.length - joining.length}/${agents.length} joined, still joining: ${hostnames(joining)}`,
      },
    ];
  }

  return [
    {
      category: DOCTOR_CATEGORY.reach,
      name: AGENT_JOIN_CHECK_NAME,
      status: CHECK_STATUS.ok,
      detail: `${agents.length} agent node(s), none still joining`,
    },
  ];
}

function hostnames(nodes: ClusterNodeRow[]): string {
  return nodes.map((n) => n.hostname).join(", ");
}

// Surface how the cluster is reached, then (tunnel only) whether its Cloudflare
// Tunnel is provisioned. A tunnel with no cfTunnelId splits two ways: if the
// platform can't provision tunnels at all, remediate is futile - flag it as a
// non-remediable config gap; otherwise it just hasn't run yet - nudge remediate.
export function reachModeChecks(cluster: HostClusterRow): DoctorCheck[] {
  const mode = cluster.reachMode;
  const checks: DoctorCheck[] = [
    {
      category: DOCTOR_CATEGORY.reach,
      name: "reach mode",
      status: CHECK_STATUS.ok,
      detail: CLUSTER_REACH_MODE_LABELS[mode] ?? mode,
    },
  ];

  if (mode !== CLUSTER_REACH_MODE.tunnel) return checks;

  if (cluster.cfTunnelId) {
    checks.push({
      category: DOCTOR_CATEGORY.reach,
      name: "tunnel provisioned",
      status: CHECK_STATUS.ok,
      detail: cluster.cfTunnelId,
    });
    return checks;
  }

  if (!tunnelPlatformConfigured()) {
    checks.push({
      category: DOCTOR_CATEGORY.reach,
      name: "tunnel provisioned",
      status: CHECK_STATUS.fail,
      detail: "not provisioned - tunnel provider not configured",
      remediation:
        "Configure the platform Cloudflare Tunnel credentials and roll the console, then run remediate.",
    });
    return checks;
  }

  checks.push({
    category: DOCTOR_CATEGORY.reach,
    name: "tunnel provisioned",
    status: CHECK_STATUS.warn,
    detail: "not provisioned",
    remediation:
      "Run remediate to create the tunnel and its in-cluster connector.",
  });
  return checks;
}

export async function addonChecks(
  hostClusterId: string,
  registryMode: string,
): Promise<DoctorCheck[]> {
  const rows = await hostClusterAddonService.list(hostClusterId);
  const byKind = new Map(rows.map((r) => [r.kind, r]));
  const required = requiredHostClusterAddons(registryMode as RegistryMode);

  const checks: DoctorCheck[] = [];
  const live: InstalledAddon[] = [];

  for (const kind of required) {
    const row = byKind.get(kind);
    if (!row) {
      checks.push({
        category: DOCTOR_CATEGORY.addons,
        name: `${kind} installed`,
        status: CHECK_STATUS.fail,
        detail: "not installed",
        remediation: "Install it from the cluster addons panel.",
      });
      continue;
    }
    if (row.state !== ADDON_STATE.installed) {
      checks.push({
        category: DOCTOR_CATEGORY.addons,
        name: `${kind} installed`,
        status: CHECK_STATUS.warn,
        detail: `state: ${row.state}`,
        remediation: "Reconcile or reinstall from the cluster addons panel.",
      });
      continue;
    }
    checks.push({
      category: DOCTOR_CATEGORY.addons,
      name: `${kind} installed`,
      status: CHECK_STATUS.ok,
      detail: row.chartVersion,
    });
    live.push({
      kind,
      namespace: row.namespace,
      releaseLabel: row.helmReleaseLabel,
    });
  }

  const workload = await addonWorkloadChecks(hostClusterId, live);
  return [...checks, ...workload.map((w) => w.check)];
}

type InstalledAddon = {
  kind: HostClusterAddonKind;
  namespace: string;
  releaseLabel: string;
};

// The required addons whose live workload is genuinely broken (not merely
// starting, and not unknown because the cluster was unreachable). Drives the
// repair step in remediate().
export async function failingRequiredAddons(
  hostClusterId: string,
  registryMode: string,
): Promise<HostClusterAddonKind[]> {
  const rows = await hostClusterAddonService.list(hostClusterId);
  const required = new Set(
    requiredHostClusterAddons(registryMode as RegistryMode),
  );
  const live: InstalledAddon[] = rows
    .filter(
      (r) =>
        r.state === ADDON_STATE.installed &&
        required.has(r.kind as HostClusterAddonKind),
    )
    .map((r) => ({
      kind: r.kind as HostClusterAddonKind,
      namespace: r.namespace,
      releaseLabel: r.helmReleaseLabel,
    }));

  const workload = await addonWorkloadChecks(hostClusterId, live);
  return workload
    .filter((w) => w.check.status === CHECK_STATUS.fail)
    .map((w) => w.kind);
}

// The row-state checks above only prove the install Job once reported success.
// This asks the cluster what is actually running, so a required addon that has
// been crash-looping for hours can no longer sit behind a green "installed".
// Unreachable apiserver degrades to warn on every addon rather than failing the
// report - the reach checks already own that diagnosis.
async function addonWorkloadChecks(
  hostClusterId: string,
  addons: InstalledAddon[],
): Promise<Array<{ kind: HostClusterAddonKind; check: DoctorCheck }>> {
  if (addons.length === 0) return [];

  let client: HostClusterK8sClient;
  try {
    client = await getHostClusterRegistry().get(hostClusterId);
  } catch {
    return addons.map(({ kind }) => ({
      kind,
      check: {
        ...summarizeAddonWorkload(kind, [], true),
        category: DOCTOR_CATEGORY.addons,
      },
    }));
  }

  const results = await Promise.allSettled(
    addons.map((a) =>
      withTimeout(
        client.core.listNamespacedPod({
          namespace: a.namespace,
          labelSelector: a.releaseLabel,
        }),
        APISERVER_TIMEOUT_MS,
        `listNamespacedPod(${a.namespace})`,
      ),
    ),
  );

  return addons.map((a, i) => {
    const res = results[i];
    const rejected = res?.status !== "fulfilled";
    const pods = res?.status === "fulfilled" ? res.value.items : [];
    const check = summarizeAddonWorkload(a.kind, pods, rejected);
    return {
      kind: a.kind,
      check: {
        ...check,
        category: DOCTOR_CATEGORY.addons,
        remediation:
          check.status === CHECK_STATUS.fail
            ? "Run remediate to reinstall it, then check its workload logs if it fails again."
            : undefined,
      },
    };
  });
}

export function rollup(checks: DoctorCheck[]): HealthCheckStatus {
  if (checks.some((c) => c.status === CHECK_STATUS.fail))
    return CHECK_STATUS.fail;
  if (checks.some((c) => c.status === CHECK_STATUS.warn))
    return CHECK_STATUS.warn;
  if (checks.some((c) => c.status === CHECK_STATUS.progressing))
    return CHECK_STATUS.progressing;
  return CHECK_STATUS.ok;
}
