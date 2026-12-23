import { config } from "@aliturki/stackberth-common/config";
import { clients } from "@aliturki/stackberth-core";
import {
  ADVISORY_LOCK_KEYS,
  tenantsRepository,
  withBlockingAdvisoryLock,
} from "@aliturki/stackberth-db";
import {
  safeDeleteDnsRecord,
  safeListDnsRecordsByName,
} from "../lib/cloudflare-safe";

const LOG_PREFIX = "[tenant-subdomain]";
const CNAME_TTL_SECONDS = 1;

const safeListByName = (
  client: clients.cloudflare.CloudflareClient,
  zoneId: string,
  name: string,
) => safeListDnsRecordsByName(client, zoneId, name, LOG_PREFIX);

const safeDelete = (
  client: clients.cloudflare.CloudflareClient,
  zoneId: string,
  id: string,
) => safeDeleteDnsRecord(client, zoneId, id, LOG_PREFIX);

type DnsEnv = {
  apiToken: string;
  zoneId: string;
  zone: string;
  cnameTarget: string;
};

function readEnv(): DnsEnv | null {
  const apiToken = config.CLOUDFLARE_API_TOKEN;
  const zoneId = config.TENANT_SUBDOMAIN_ZONE_ID;
  const zone = config.TENANT_SUBDOMAIN_ZONE;
  const cnameTarget = config.TENANT_SUBDOMAIN_CNAME_TARGET;
  if (!apiToken || !zoneId || !zone || !cnameTarget) return null;
  return { apiToken, zoneId, zone, cnameTarget };
}

export function tenantSubdomainHost(
  subdomain: string,
  zone = config.TENANT_SUBDOMAIN_ZONE,
): string | null {
  return zone ? `${subdomain}.${zone}` : null;
}

export type SubdomainSyncResult =
  | { status: "disabled" }
  | { status: "removed" }
  | { status: "registered"; cfDnsRecordId: string; host: string }
  | { status: "noop" };

// Mirrors syncTenantCustomHostname (DNS records primitive vs Custom Hostnames).
// Always re-reads the row under a blocking advisory lock so concurrent updates
// serialize against the latest DB truth, never the caller's snapshot.
export async function syncTenantSubdomain(args: {
  tenantId: string;
  previousCfDnsRecordId: string | null;
}): Promise<SubdomainSyncResult> {
  const env = readEnv();
  if (!env) {
    console.info(
      "[tenant-subdomain] disabled (TENANT_SUBDOMAIN_* or CLOUDFLARE_API_TOKEN not set)",
    );
    return { status: "disabled" };
  }
  return withBlockingAdvisoryLock(
    ADVISORY_LOCK_KEYS.TENANT_SUBDOMAIN_SYNC,
    () => syncUnderLock(env, args),
  );
}

async function syncUnderLock(
  env: DnsEnv,
  args: { tenantId: string; previousCfDnsRecordId: string | null },
): Promise<SubdomainSyncResult> {
  const client = clients.cloudflare.createCloudflareClient(env.apiToken);
  const current = await tenantsRepository.getById(args.tenantId);

  if (!current) return removeOrphan(client, env, args.previousCfDnsRecordId);
  if (!current.subdomain) {
    return clearStaleRecord(client, env, args.tenantId, current.cfDnsRecordId);
  }
  const host = `${current.subdomain}.${env.zone}`;
  if (current.cfDnsRecordId) {
    const refreshed = await refreshExisting(
      client,
      env,
      args.tenantId,
      current.cfDnsRecordId,
      host,
    );
    if (refreshed) return refreshed;
  }
  return registerNew(client, env, args.tenantId, host, current.cfDnsRecordId);
}

async function removeOrphan(
  client: clients.cloudflare.CloudflareClient,
  env: DnsEnv,
  previousId: string | null,
): Promise<SubdomainSyncResult> {
  if (previousId) await safeDelete(client, env.zoneId, previousId);
  return { status: "removed" };
}

async function clearStaleRecord(
  client: clients.cloudflare.CloudflareClient,
  env: DnsEnv,
  tenantId: string,
  cfDnsRecordId: string | null,
): Promise<SubdomainSyncResult> {
  if (!cfDnsRecordId) return { status: "removed" };
  const deleted = await safeDelete(client, env.zoneId, cfDnsRecordId);
  if (!deleted) return { status: "noop" };
  await tenantsRepository.setDnsRecordState(tenantId, {
    cfDnsRecordId: null,
  });
  return { status: "removed" };
}

async function refreshExisting(
  client: clients.cloudflare.CloudflareClient,
  env: DnsEnv,
  tenantId: string,
  cfDnsRecordId: string,
  desiredHost: string,
): Promise<SubdomainSyncResult | null> {
  const live = await getOrNull(client, env.zoneId, cfDnsRecordId);
  if (!live) return null;
  if (live.name === desiredHost && live.content === env.cnameTarget) {
    await tenantsRepository.setDnsRecordState(tenantId, {
      cfDnsRecordId: live.id,
    });
    return { status: "registered", cfDnsRecordId: live.id, host: desiredHost };
  }
  // Name or target drifted - patch in place; CF accepts changing both.
  try {
    const updated = await clients.cloudflare.patchDnsRecord(
      client,
      env.zoneId,
      cfDnsRecordId,
      {
        type: "CNAME",
        name: desiredHost,
        content: env.cnameTarget,
        ttl: CNAME_TTL_SECONDS,
        proxied: true,
      },
    );
    await tenantsRepository.setDnsRecordState(tenantId, {
      cfDnsRecordId: updated.id,
    });
    return {
      status: "registered",
      cfDnsRecordId: updated.id,
      host: desiredHost,
    };
  } catch (err) {
    console.warn(
      `[tenant-subdomain] patch failed cfDnsRecordId=${cfDnsRecordId}; recreating`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

async function registerNew(
  client: clients.cloudflare.CloudflareClient,
  env: DnsEnv,
  tenantId: string,
  host: string,
  staleId: string | null,
): Promise<SubdomainSyncResult> {
  // Dedupe: CF will reject CREATE if a record already exists for this name.
  // Adopt an existing one rather than failing.
  const existing = await safeListByName(client, env.zoneId, host);
  const adopt = existing.find(
    (r) => r.type === "CNAME" && r.content === env.cnameTarget,
  );
  let recordId: string;
  if (adopt) {
    recordId = adopt.id;
  } else {
    const created = await clients.cloudflare.createDnsRecord(
      client,
      env.zoneId,
      {
        type: "CNAME",
        name: host,
        content: env.cnameTarget,
        ttl: CNAME_TTL_SECONDS,
        proxied: true,
        comment: `tenant ${tenantId}`,
      },
    );
    recordId = created.id;
  }
  let saved: boolean;
  try {
    saved = await tenantsRepository.setDnsRecordState(tenantId, {
      cfDnsRecordId: recordId,
    });
  } catch (err) {
    if (!adopt) await safeDelete(client, env.zoneId, recordId);
    throw err;
  }
  if (!saved) {
    if (!adopt) await safeDelete(client, env.zoneId, recordId);
    return { status: "removed" };
  }
  if (staleId && staleId !== recordId) {
    await safeDelete(client, env.zoneId, staleId);
  }
  return { status: "registered", cfDnsRecordId: recordId, host };
}

async function getOrNull(
  client: clients.cloudflare.CloudflareClient,
  zoneId: string,
  id: string,
): Promise<clients.cloudflare.DnsRecord | null> {
  try {
    return await clients.cloudflare.getDnsRecord(client, zoneId, id);
  } catch (err) {
    console.warn(
      `[tenant-subdomain] get failed cfDnsRecordId=${id}; treating as missing`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
