import { config } from "@aliturki/stackberth-common/config";
import {
  CLUSTER_REACH_MODE,
  REGISTRY_MODE,
} from "@aliturki/stackberth-common/constants";
import { cloudflare, k8s } from "@aliturki/stackberth-core/clients";
import {
  ADVISORY_LOCK_KEYS,
  type HostClusterRow,
  hostClustersRepository,
  tenantsRepository,
  withBlockingAdvisoryLock,
} from "@aliturki/stackberth-db";
import {
  safeDeleteDnsRecord,
  safeListDnsRecordsByName,
} from "../lib/cloudflare-safe";
import { errorMessage } from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";
import { tenantAppBaseDomain } from "../lib/tenant-app-host";
import { deriveRegistryHost } from "./registry";

const LOG_PREFIX = "[host-cluster-app-dns]";
// CF free-plan minimum for an explicit TTL; low so a node-IP change (EIP swap,
// added worker) propagates fast. DNS-only records, so CF doesn't force auto.
const APP_DNS_TTL_SECONDS = 60;

// IPv6 addresses must be AAAA records; CF rejects an IPv6 in an A record.
function recordTypeForIp(ip: string): "A" | "AAAA" {
  return ip.includes(":") ? "AAAA" : "A";
}
function recordKey(type: string, content: string): string {
  return `${type} ${content}`;
}

type AppDnsEnv = { apiToken: string; zoneId: string };

function readEnv(): AppDnsEnv | null {
  const apiToken = config.CLOUDFLARE_API_TOKEN;
  const zoneId = config.TENANT_APP_ZONE_ID;
  if (!apiToken || !zoneId) return null;
  return { apiToken, zoneId };
}

// One wildcard per tenant cluster, matching the tenant's app base domain
// (tenantAppBaseDomain): `*.<tenant>.example.com` for external (B2B2C) tenants,
// `*.example.com` (apex) for the platform tenant. The app Ingress host
// nests one label deeper, which the wildcard matches. The apex platform
// wildcard is shadowed by CF's explicit records (console apex, registry-*), so
// it only catches app hosts. DNS-only so traffic + LE HTTP-01 reach the node
// directly. Wildcard records work on all CF plans when unproxied
// (https://developers.cloudflare.com/dns/manage-dns-records/reference/wildcard-dns-records/).
export function tenantAppWildcardHost(tenant: {
  id: string;
  slug: string;
}): string {
  return `*.${tenantAppBaseDomain(tenant)}`;
}

type NodeRow = Awaited<ReturnType<typeof k8s.listNodes>>[number];

function nodeExternalIps(nodes: NodeRow[]): string[] {
  const ips = new Set<string>();
  for (const node of nodes) {
    for (const addr of node.status?.addresses ?? []) {
      if (addr.type === "ExternalIP" && addr.address) ips.add(addr.address);
    }
  }
  return [...ips].sort();
}

export type AppDnsSyncResult =
  | { status: "disabled" }
  | { status: "noop" }
  | { status: "synced"; host: string; ips: string[] }
  | { status: "tunnel"; host: string; target: string };

// Node-advertised ExternalIPs (K3s --node-external-ip) are authoritative: they
// track the box's real current public IP, so they self-heal across IP churn
// (EC2 stop/start). The operator-supplied host_cluster.ingressPublicIps is the
// fallback for the window before any node advertises one (or a cluster that
// can't). The K8s read is best-effort: an unreachable cluster falls back too.
async function resolveIngressIps(row: HostClusterRow): Promise<string[]> {
  try {
    const client = await getHostClusterRegistry().get(row.id);
    const nodeIps = nodeExternalIps(await k8s.listNodes(client));
    if (nodeIps.length > 0) return nodeIps;
  } catch (err) {
    console.warn(
      "[host-cluster-app-dns] node IP read failed; using stored IPs",
      {
        hostClusterId: row.id,
        err: errorMessage(err),
      },
    );
  }
  return [...new Set(row.ingressPublicIps)].sort();
}

function sameIpSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((ip) => set.has(ip));
}

// Reconcile the tenant's wildcard A record set to the cluster's reach IPs.
// Best-effort, idempotent, safe to re-run. Serialized so two replicas (or
// activation + a later resync) never race the same CF record set.
export async function syncHostClusterAppDns(
  row: HostClusterRow,
): Promise<AppDnsSyncResult> {
  const env = readEnv();
  if (!env) {
    console.info(
      "[host-cluster-app-dns] disabled (TENANT_APP_ZONE_ID or CLOUDFLARE_API_TOKEN not set)",
    );
    return { status: "disabled" };
  }
  return withBlockingAdvisoryLock(
    ADVISORY_LOCK_KEYS.HOST_CLUSTER_APP_DNS_SYNC,
    () => syncUnderLock(env, row),
  );
}

// The platform-managed registry (zot addon) is served through the same
// cluster ingress as tenant apps, but its host sits one label above the
// tenant wildcard (`registry-<slug>.<zone>`), so the wildcard never covers
// it for non-platform tenants - it needs its own explicit record, synced
// with the same reach-mode logic. BYO registries and custom registry hosts
// are external; their DNS is not ours to write.
function platformRegistryHost(row: HostClusterRow): string | null {
  if (row.registryMode !== REGISTRY_MODE["zot-addon"]) return null;
  if (row.registryHost) return null;
  return deriveRegistryHost(row.slug);
}

async function syncUnderLock(
  env: AppDnsEnv,
  row: HostClusterRow,
): Promise<AppDnsSyncResult> {
  const tenant = await tenantsRepository.getById(row.tenantId);
  if (!tenant) return { status: "noop" };
  const host = tenantAppWildcardHost(tenant);
  const registryHost = platformRegistryHost(row);
  const mode = row.reachMode;

  switch (mode) {
    case CLUSTER_REACH_MODE["public-ip"]: {
      const result = await syncPublicIp(env, row, host);
      if (registryHost) await syncPublicIp(env, row, registryHost);
      return result;
    }
    case CLUSTER_REACH_MODE.tunnel: {
      const result = await syncTunnel(env, row, host);
      if (registryHost) await syncTunnel(env, row, registryHost);
      return result;
    }
    default: {
      const _exhaustive: never = mode;
      return _exhaustive;
    }
  }
}

// reachMode=tunnel: point the tenant wildcard at the cluster's Cloudflare
// Tunnel via a proxied CNAME to <cfTunnelId>.cfargotunnel.com. The tunnel +
// in-cluster connector are provisioned by host-cluster-tunnel.service; this
// owns only the DNS. Proxied (orange-cloud) is mandatory - a cfargotunnel
// target resolves only through Cloudflare's edge. Any stale A/AAAA (from a
// prior public-ip mode) or CNAME to a superseded tunnel is swept.
async function syncTunnel(
  env: AppDnsEnv,
  row: HostClusterRow,
  host: string,
): Promise<AppDnsSyncResult> {
  if (!row.cfTunnelId) {
    console.warn(
      "[host-cluster-app-dns] reachMode=tunnel but no cfTunnelId; CNAME unchanged",
      { hostClusterId: row.id },
    );
    return { status: "noop" };
  }
  const target = `${row.cfTunnelId}.cfargotunnel.com`;
  const client = cloudflare.createCloudflareClient(env.apiToken);
  const records = await safeListDnsRecordsByName(
    client,
    env.zoneId,
    host,
    LOG_PREFIX,
  );
  const wanted = records.find(
    (r) => r.type === "CNAME" && r.content === target,
  );
  for (const rec of records) {
    if (rec === wanted) continue;
    await safeDeleteDnsRecord(client, env.zoneId, rec.id, LOG_PREFIX);
  }
  if (!wanted) {
    await cloudflare.createDnsRecord(client, env.zoneId, {
      type: "CNAME",
      name: host,
      content: target,
      // TTL is auto for proxied records; 1 = "automatic" in the CF API.
      ttl: 1,
      proxied: true,
      comment: `host cluster ${row.id} tunnel`,
    });
  }
  return { status: "tunnel", host, target };
}

async function syncPublicIp(
  env: AppDnsEnv,
  row: HostClusterRow,
  host: string,
): Promise<AppDnsSyncResult> {
  const ips = await resolveIngressIps(row);
  // Never blackhole: with no known IP, leave existing records as-is.
  if (ips.length === 0) {
    console.warn(
      "[host-cluster-app-dns] no ingress public IPs; records unchanged",
      {
        hostClusterId: row.id,
      },
    );
    return { status: "noop" };
  }

  // Self-freshen the stored snapshot so it stops drifting from the nodes'
  // real IPs (the root cause of stale wildcard records after IP churn).
  if (!sameIpSet(ips, row.ingressPublicIps)) {
    await hostClustersRepository.update({ id: row.id, ingressPublicIps: ips });
  }

  const client = cloudflare.createCloudflareClient(env.apiToken);
  const existing = (
    await safeListDnsRecordsByName(client, env.zoneId, host, LOG_PREFIX)
  ).filter((r) => r.type === "A" || r.type === "AAAA");
  const have = new Set(existing.map((r) => recordKey(r.type, r.content)));
  const want = new Set(ips.map((ip) => recordKey(recordTypeForIp(ip), ip)));

  for (const ip of ips) {
    const type = recordTypeForIp(ip);
    if (have.has(recordKey(type, ip))) continue;
    await cloudflare.createDnsRecord(client, env.zoneId, {
      type,
      name: host,
      content: ip,
      ttl: APP_DNS_TTL_SECONDS,
      proxied: false,
      comment: `host cluster ${row.id}`,
    });
  }
  for (const rec of existing) {
    if (want.has(recordKey(rec.type, rec.content))) continue;
    await safeDeleteDnsRecord(client, env.zoneId, rec.id, LOG_PREFIX);
  }
  return { status: "synced", host, ips };
}

// Drop every wildcard A record for the tenant. Called from host_cluster
// softDelete (external-resource cascade-clean). Reaches CF only, not the
// cluster (which may already be gone): delete-by-name, no node read.
export async function removeHostClusterAppDns(
  row: HostClusterRow,
): Promise<{ skipped: boolean; deleted: number; failed: number }> {
  const env = readEnv();
  if (!env) return { skipped: true, deleted: 0, failed: 0 };
  const tenant = await tenantsRepository.getById(row.tenantId);
  if (!tenant) return { skipped: true, deleted: 0, failed: 0 };
  const hosts = [tenantAppWildcardHost(tenant)];
  const registryHost = platformRegistryHost(row);
  if (registryHost) hosts.push(registryHost);
  const client = cloudflare.createCloudflareClient(env.apiToken);
  let deleted = 0;
  let failed = 0;
  for (const host of hosts) {
    for (const rec of await safeListDnsRecordsByName(
      client,
      env.zoneId,
      host,
      LOG_PREFIX,
    )) {
      // A/AAAA (public-ip mode) and CNAME (tunnel mode) both belong to us.
      if (rec.type !== "A" && rec.type !== "AAAA" && rec.type !== "CNAME") {
        continue;
      }
      const ok = await safeDeleteDnsRecord(
        client,
        env.zoneId,
        rec.id,
        LOG_PREFIX,
      );
      if (ok) deleted += 1;
      else failed += 1;
    }
  }
  return { skipped: false, deleted, failed };
}
