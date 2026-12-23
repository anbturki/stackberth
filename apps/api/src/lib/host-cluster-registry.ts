import { createHash } from "node:crypto";
import { APISERVER_REACH_MODE } from "@aliturki/stackberth-common/constants";
import { cloudflare, k8s } from "@aliturki/stackberth-core/clients";
import {
  decryptPayload,
  type HostClusterRow,
  hostClustersRepository,
  organizationsRepository,
} from "@aliturki/stackberth-db";
import { BadRequestError, ConflictError, NotFoundError } from "./errors";

export type HostClusterK8sClient = Awaited<
  ReturnType<k8s.HostClusterClientRegistry["get"]>
>;

let cached: k8s.HostClusterClientRegistry | null = null;

export function getHostClusterRegistry(): k8s.HostClusterClientRegistry {
  if (cached) return cached;
  cached = k8s.createHostClusterClientRegistry({
    loadKubeconfigForCluster: async (id) => {
      const row = await hostClustersRepository.getById(id);
      if (!row) throw new NotFoundError("HostCluster");
      if (!row.kubeconfigEncryptedB64) {
        throw new BadRequestError(
          `host cluster ${row.slug} has no kubeconfig stored`,
          "host_cluster.kubeconfig_missing",
        );
      }
      const yaml = await decryptPayload(row.kubeconfigEncryptedB64);
      const extraHeaders = await accessHeadersForCluster(row);
      // Headers are part of the cache key: rotating the Access token has to
      // produce a new client, not reuse the one holding the revoked secret.
      const fingerprint = createHash("sha256")
        .update(yaml)
        .update(JSON.stringify(extraHeaders ?? null))
        .digest("hex");
      return { yaml, fingerprint, ...(extraHeaders ? { extraHeaders } : {}) };
    },
  });
  return cached;
}

// The one place apiserverReachMode selects credentials. tailscale-proxy carries
// no headers: the operator proxy authenticates by tailnet identity, so adding
// any would be inert. cf-tunnel-access presents the Access service token that
// the application in front of the cluster's hostname admits.
//
// A cf-tunnel-access cluster whose token is missing fails loudly rather than
// falling through header-less - Access would answer with an HTML login redirect
// that surfaces as an unparseable API response rather than an auth error.
async function accessHeadersForCluster(
  row: HostClusterRow,
): Promise<Record<string, string> | undefined> {
  if (row.apiserverReachMode !== APISERVER_REACH_MODE["cf-tunnel-access"]) {
    return undefined;
  }
  if (!row.cfAccessClientId || !row.cfAccessClientSecretEncryptedB64) {
    throw new BadRequestError(
      `host cluster ${row.slug} is set to tunnel reach but has no Access service token`,
      "host_cluster.access_token_missing",
    );
  }
  return cloudflare.accessServiceTokenHeaders({
    clientId: row.cfAccessClientId,
    clientSecret: await decryptPayload(row.cfAccessClientSecretEncryptedB64),
  });
}

export type ResolvedHostCluster = {
  client: HostClusterK8sClient;
  hostClusterId: string;
};

// Resolve an org's active host cluster row: org -> tenant -> active host
// cluster. The single resolution edge for "which cluster does this org's work
// land on"; there is no static/global host.
export async function hostClusterRowForOrg(
  orgId: string,
): Promise<HostClusterRow> {
  const org = await organizationsRepository.getById(orgId);
  if (!org) throw new NotFoundError("Organization");
  const hostCluster = await hostClustersRepository.getActiveByTenant(
    org.tenantId,
  );
  if (!hostCluster) {
    throw new ConflictError(
      "No active host cluster for this tenant; bootstrap one first",
      "host_cluster.none_active",
    );
  }
  return hostCluster;
}

// Resolve the k8s client for an org's host cluster. Every org-scoped workload
// (build, managed services, logs) goes through this.
export async function hostClientForOrg(
  orgId: string,
): Promise<ResolvedHostCluster> {
  const hostCluster = await hostClusterRowForOrg(orgId);
  const client = await getHostClusterRegistry().get(hostCluster.id);
  return { client, hostClusterId: hostCluster.id };
}
