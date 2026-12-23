import { config } from "@aliturki/stackberth-common/config";
import { CLUSTER_REACH_MODE } from "@aliturki/stackberth-common/constants";
import { cloudflare } from "@aliturki/stackberth-core/clients";
import { hostClustersRepository } from "@aliturki/stackberth-db";

const LOG_PREFIX = "[app-edge-cert]";

type Env = { apiToken: string; zoneId: string };

function readEnv(): Env | null {
  const apiToken = config.CF_TUNNEL_API_TOKEN ?? config.CF_ACCOUNT_API_TOKEN;
  const zoneId = config.TENANT_APP_ZONE_ID;
  if (!apiToken || !zoneId) return null;
  return { apiToken, zoneId };
}

// Tunnel-reach clusters serve app traffic proxied through the CF edge, where
// the free Universal cert covers only one subdomain level - app hosts are
// deeper, so each needs a per-hostname Cloudflare-for-SaaS cert (free tier:
// 100 hostnames). Same-zone custom hostnames work.
// Public-ip clusters terminate TLS at the cluster ingress; no edge cert.
export async function ensureAppEdgeCert(
  tenantId: string,
  host: string,
): Promise<void> {
  const cluster = await hostClustersRepository.getActiveByTenant(tenantId);
  if (!cluster) return;
  if (cluster.reachMode !== CLUSTER_REACH_MODE.tunnel) {
    return;
  }
  const env = readEnv();
  if (!env) {
    console.info(`${LOG_PREFIX} disabled (tunnel token or app zone id unset)`);
    return;
  }
  const client = cloudflare.createCloudflareClient(env.apiToken);
  const existing = await cloudflare.listCustomHostnamesByName(
    client,
    env.zoneId,
    host,
  );
  if (existing.length > 0) return;
  // Platform app hosts sit under the proxied app wildcard, so HTTP DCV
  // self-validates at the CF edge without any per-host DNS record. Pin it
  // explicitly: the config default drives the BYO custom-domain feature
  // (delegated/txt), which would otherwise leave these stuck pending TXT.
  const created = await cloudflare.createCustomHostname(
    client,
    env.zoneId,
    host,
    {
      sslMethod: cloudflare.CF_HOSTNAME_SSL_METHOD.http,
    },
  );
  console.info(`${LOG_PREFIX} registered ${host}`, {
    id: created.id,
    status: created.status,
  });
}

// Best-effort cleanup on app delete. Runs regardless of the cluster's current
// reach mode: the registration may predate a mode flip.
export async function removeAppEdgeCert(host: string): Promise<void> {
  const env = readEnv();
  if (!env) return;
  const client = cloudflare.createCloudflareClient(env.apiToken);
  const rows = await cloudflare.listCustomHostnamesByName(
    client,
    env.zoneId,
    host,
  );
  for (const row of rows) {
    await cloudflare.deleteCustomHostname(client, env.zoneId, row.id);
  }
}
