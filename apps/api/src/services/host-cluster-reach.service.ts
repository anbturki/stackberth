import {
  CLUSTER_REACH_MODE,
  type ClusterReachMode,
} from "@aliturki/stackberth-common/constants";
import { k8s } from "@aliturki/stackberth-core/clients";
import { tenantsRepository } from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";
import { isVerifyTimeout, raceVerifyTimeout } from "../lib/host-verify-timeout";
import { hostClusterService } from "./host-cluster.service";
import { tenantAppWildcardHost } from "./host-cluster-app-dns.service";
import { tunnelPlatformConfigured } from "./host-cluster-tunnel.service";

export const CONNECTOR_HEALTHS = ["ready", "degraded", "unknown"] as const;
export type ConnectorHealth = (typeof CONNECTOR_HEALTHS)[number];

export type ConnectorStatus = {
  health: ConnectorHealth;
  totalPods: number;
  readyPods: number;
  phases: Record<string, number>;
  // Set only when health is "unknown" (the connector could not be read).
  detail: string | null;
};

export type HostClusterReach = {
  hostClusterId: string;
  reachMode: ClusterReachMode;
  // *.<tenant app base>, the wildcard that fronts every app on this cluster.
  wildcardHost: string;
  // Populated in public-ip mode: the node ExternalIPs the wildcard A record
  // points at.
  ingressPublicIps: string[];
  tunnel: {
    // Whether the platform holds Cloudflare tunnel credentials at all.
    platformConfigured: boolean;
    tunnelId: string | null;
    // The wildcard CNAME target in tunnel mode: <tunnelId>.cfargotunnel.com.
    cnameTarget: string | null;
    // Live connector readiness; null unless the cluster is in tunnel mode.
    connector: ConnectorStatus | null;
  };
};

// One-call reach/tunnel status for a host cluster. Cross-tenant admin read;
// deliberately surfaces no secrets (never the connector token or kubeconfig).
export async function getHostClusterReach(
  hostClusterId: string,
): Promise<HostClusterReach> {
  const cluster = await hostClusterService.getById(hostClusterId);
  const tenant = await tenantsRepository.getById(cluster.tenantId);
  const wildcardHost = tenant
    ? tenantAppWildcardHost(tenant)
    : cluster.tenantId;
  const isTunnel = cluster.reachMode === CLUSTER_REACH_MODE.tunnel;
  return {
    hostClusterId: cluster.id,
    reachMode: cluster.reachMode,
    wildcardHost,
    ingressPublicIps: cluster.ingressPublicIps,
    tunnel: {
      platformConfigured: tunnelPlatformConfigured(),
      tunnelId: cluster.cfTunnelId,
      cnameTarget: cluster.cfTunnelId
        ? `${cluster.cfTunnelId}.cfargotunnel.com`
        : null,
      connector: isTunnel ? await readConnector(hostClusterId) : null,
    },
  };
}

// Read connector readiness through the host-cluster client, bounded so an
// unreachable apiserver reports "unknown" rather than hanging the call.
async function readConnector(hostClusterId: string): Promise<ConnectorStatus> {
  try {
    const client = await getHostClusterRegistry().get(hostClusterId);
    const status = await raceVerifyTimeout(k8s.readCloudflaredStatus(client));
    if (isVerifyTimeout(status)) {
      return unknownConnector("apiserver read timed out");
    }
    const health: ConnectorHealth =
      status.totalPods > 0 && status.readyPods === status.totalPods
        ? "ready"
        : "degraded";
    return { ...status, health, detail: null };
  } catch (err) {
    // Keep the raw client error (which can embed the apiserver FQDN + namespace)
    // in server logs only; the tool surface gets a generic reason.
    console.error(
      "[host-cluster-reach] connector read failed",
      { hostClusterId },
      errorMessage(err),
    );
    return unknownConnector("connector could not be read");
  }
}

function unknownConnector(detail: string): ConnectorStatus {
  return {
    health: "unknown",
    totalPods: 0,
    readyPods: 0,
    phases: {},
    detail,
  };
}
