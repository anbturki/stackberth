import { config } from "@aliturki/stackberth-common/config";
import { APISERVER_REACH_MODE } from "@aliturki/stackberth-common/constants";
import { cloudflare } from "@aliturki/stackberth-core/clients";
import {
  type HostClusterRow,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import { encryptPayload } from "@aliturki/stackberth-db/crypto";
import { apiserverTunnelHost } from "../lib/apiserver-host";
import {
  safeDeleteDnsRecord,
  safeListDnsRecordsByName,
} from "../lib/cloudflare-safe";
import { errorMessage } from "../lib/errors";

const LOG_PREFIX = "[host-cluster-apiserver-access]";

const ACCESS_RESULT_STATUSES = ["provisioned", "skipped", "disabled"] as const;
export type ApiserverAccessStatus = (typeof ACCESS_RESULT_STATUSES)[number];

export type ApiserverAccessResult = {
  status: ApiserverAccessStatus;
  hostname?: string;
};

type AccessEnv = { apiToken: string; accountId: string; zoneId: string };

// The Access application and the tunnel must live in the same account, and the
// hostname's zone with them - a cfargotunnel CNAME only proxies within one
// account. Mirrors the CF_TUNNEL_* preference in host-cluster-tunnel.service.
function readEnv(): AccessEnv | null {
  const apiToken = config.CF_TUNNEL_API_TOKEN ?? config.CF_ACCOUNT_API_TOKEN;
  const accountId = config.CF_TUNNEL_ACCOUNT_ID ?? config.CF_ACCOUNT_ID;
  const zoneId = config.TENANT_APP_ZONE_ID;
  if (!apiToken || !accountId || !zoneId) return null;
  return { apiToken, accountId, zoneId };
}

export function apiserverAccessConfigured(): boolean {
  return readEnv() !== null;
}

// Provision the edge in front of a cf-tunnel-access cluster's API server: a
// proxied CNAME onto the cluster's own tunnel, a service token for the console,
// and an Access application admitting only that token.
//
// Idempotent. The service token is the one non-recoverable piece - Cloudflare
// discloses its secret only at creation - so it is persisted before anything
// else consumes it, and a run that finds one stored never issues a second.
export async function ensureApiserverAccess(
  row: HostClusterRow,
): Promise<ApiserverAccessResult> {
  if (row.apiserverReachMode !== APISERVER_REACH_MODE["cf-tunnel-access"]) {
    return { status: "skipped" };
  }
  if (!row.cfTunnelId) {
    return { status: "skipped" };
  }
  const env = readEnv();
  if (!env) {
    console.info(`${LOG_PREFIX} disabled (no CF account/zone pair configured)`);
    return { status: "disabled" };
  }

  const client = cloudflare.createCloudflareClient(env.apiToken);
  const hostname = apiserverTunnelHost(row);

  await ensureDnsRecord(client, env.zoneId, hostname, row.cfTunnelId);
  const serviceTokenId = await ensureServiceToken(client, env.accountId, row);
  await ensureApplication(client, env.accountId, row, hostname, serviceTokenId);

  return { status: "provisioned", hostname };
}

async function ensureDnsRecord(
  client: cloudflare.CloudflareClient,
  zoneId: string,
  hostname: string,
  tunnelId: string,
): Promise<void> {
  const content = `${tunnelId}.cfargotunnel.com`;
  const existing = await safeListDnsRecordsByName(
    client,
    zoneId,
    hostname,
    LOG_PREFIX,
  );
  const match = existing.find(
    (r) => r.type === "CNAME" && r.content === content,
  );
  if (match) return;
  // Any other record on this name points somewhere stale (a re-created tunnel,
  // a mode flip). Clear it before claiming the name.
  for (const stale of existing) {
    await safeDeleteDnsRecord(client, zoneId, stale.id, LOG_PREFIX);
  }
  await cloudflare.createDnsRecord(client, zoneId, {
    type: "CNAME",
    name: hostname,
    content,
    // Proxied so Access can gate it: an unproxied record bypasses the edge
    // entirely and the policy would never run.
    proxied: true,
    ttl: 1,
  });
}

async function ensureServiceToken(
  client: cloudflare.CloudflareClient,
  accountId: string,
  row: HostClusterRow,
): Promise<string> {
  if (row.cfAccessServiceTokenId && row.cfAccessClientId) {
    return row.cfAccessServiceTokenId;
  }
  const token = await cloudflare.createAccessServiceToken(
    client,
    accountId,
    `stackberth-console-${row.slug}`,
  );
  if (!token.client_secret) {
    throw new Error(
      "Cloudflare returned an Access service token without a client_secret",
    );
  }
  await hostClustersRepository.update({
    id: row.id,
    cfAccessServiceTokenId: token.id,
    cfAccessClientId: token.client_id,
    cfAccessClientSecretEncryptedB64: await encryptPayload(token.client_secret),
  });
  return token.id;
}

async function ensureApplication(
  client: cloudflare.CloudflareClient,
  accountId: string,
  row: HostClusterRow,
  hostname: string,
  serviceTokenId: string,
): Promise<void> {
  const existing = await cloudflare.findAccessApplicationByHostname(
    client,
    accountId,
    hostname,
  );
  if (existing) {
    if (existing.id !== row.cfAccessAppId) {
      await hostClustersRepository.update({
        id: row.id,
        cfAccessAppId: existing.id,
      });
    }
    return;
  }
  const app = await cloudflare.createAccessApplication(client, accountId, {
    name: `stackberth apiserver ${row.slug}`,
    hostname,
    serviceTokenId,
  });
  await hostClustersRepository.update({ id: row.id, cfAccessAppId: app.id });
}

// Cascade-clean on teardown or a reach-mode flip. Best-effort: a CF failure
// never blocks the caller, but every failure is named so the doctor can surface
// a half-torn-down edge.
export async function removeApiserverAccess(
  row: HostClusterRow,
): Promise<{ skipped: boolean; failures: string[] }> {
  const env = readEnv();
  if (!env) return { skipped: true, failures: [] };

  const client = cloudflare.createCloudflareClient(env.apiToken);
  const failures: string[] = [];

  if (row.cfAccessAppId) {
    try {
      await cloudflare.deleteAccessApplication(
        client,
        env.accountId,
        row.cfAccessAppId,
      );
    } catch (err) {
      failures.push("access application delete");
      console.warn(`${LOG_PREFIX} application delete failed`, {
        hostClusterId: row.id,
        err: errorMessage(err),
      });
    }
  }

  if (row.cfAccessServiceTokenId) {
    try {
      await cloudflare.deleteAccessServiceToken(
        client,
        env.accountId,
        row.cfAccessServiceTokenId,
      );
    } catch (err) {
      failures.push("access service token delete");
      console.warn(`${LOG_PREFIX} service token delete failed`, {
        hostClusterId: row.id,
        err: errorMessage(err),
      });
    }
  }

  const hostname = apiserverTunnelHost(row);
  for (const record of await safeListDnsRecordsByName(
    client,
    env.zoneId,
    hostname,
    LOG_PREFIX,
  )) {
    if (!(await safeDeleteDnsRecord(client, env.zoneId, record.id, LOG_PREFIX)))
      failures.push("apiserver dns delete");
  }

  await hostClustersRepository.update({
    id: row.id,
    cfAccessAppId: null,
    cfAccessServiceTokenId: null,
    cfAccessClientId: null,
    cfAccessClientSecretEncryptedB64: null,
  });

  return { skipped: false, failures };
}
