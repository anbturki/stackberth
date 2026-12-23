import { clients } from "@aliturki/stackberth-core";
import {
  ADVISORY_LOCK_KEYS,
  tenantsRepository,
  withBlockingAdvisoryLock,
} from "@aliturki/stackberth-db";

const HTTP_NOT_FOUND = 404;

type CustomHostnameStatus = clients.cloudflare.CustomHostnameStatus;

type CfEnv = { apiToken: string; zoneId: string };

function readEnv(): CfEnv | null {
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  const zoneId = process.env.CLOUDFLARE_ZONE_ID;
  if (!apiToken || !zoneId) return null;
  return { apiToken, zoneId };
}

export type DomainSyncResult =
  | { status: "disabled" }
  | { status: "removed" }
  | {
      status: "registered";
      cfHostnameId: string;
      cfStatus: CustomHostnameStatus;
    }
  | { status: "noop" };

// Entry point for tenant.service mutations AND admin "Re-verify". Acquires a
// global blocking advisory lock so concurrent updates serialize against
// current DB truth; under the lock we always re-read the row and reconcile,
// never trusting the caller's snapshot. `previousCfHostnameId` covers the
// soft-delete path where the row is already gone by the time we acquire.
export async function syncTenantCustomHostname(args: {
  tenantId: string;
  previousCfHostnameId: string | null;
}): Promise<DomainSyncResult> {
  const env = readEnv();
  if (!env) {
    console.info(
      "[tenant-domain] disabled (CLOUDFLARE_API_TOKEN/CLOUDFLARE_ZONE_ID not set)",
    );
    return { status: "disabled" };
  }
  return withBlockingAdvisoryLock(ADVISORY_LOCK_KEYS.TENANT_DOMAIN_SYNC, () =>
    syncUnderLock(env, args),
  );
}

async function syncUnderLock(
  env: CfEnv,
  args: { tenantId: string; previousCfHostnameId: string | null },
): Promise<DomainSyncResult> {
  const client = clients.cloudflare.createCloudflareClient(env.apiToken);
  const current = await tenantsRepository.getById(args.tenantId);

  if (!current) return removeOrphan(client, env, args.previousCfHostnameId);
  if (!current.customDomain) {
    return clearStaleHostname(client, env, args.tenantId, current.cfHostnameId);
  }
  if (current.cfHostnameId) {
    const refreshed = await refreshExisting(
      client,
      env,
      args.tenantId,
      current.cfHostnameId,
      current.customDomain,
    );
    if (refreshed) return refreshed;
  }
  return registerNew(
    client,
    env,
    args.tenantId,
    current.customDomain,
    current.cfHostnameId,
  );
}

async function removeOrphan(
  client: clients.cloudflare.CloudflareClient,
  env: CfEnv,
  previousId: string | null,
): Promise<DomainSyncResult> {
  if (previousId) await safeDelete(client, env.zoneId, previousId);
  return { status: "removed" };
}

async function clearStaleHostname(
  client: clients.cloudflare.CloudflareClient,
  env: CfEnv,
  tenantId: string,
  cfHostnameId: string | null,
): Promise<DomainSyncResult> {
  if (!cfHostnameId) return { status: "removed" };
  const deleted = await safeDelete(client, env.zoneId, cfHostnameId);
  if (!deleted) return { status: "noop" };
  await tenantsRepository.setCustomHostnameState(tenantId, {
    cfHostnameId: null,
    customDomainStatus: null,
  });
  return { status: "removed" };
}

async function refreshExisting(
  client: clients.cloudflare.CloudflareClient,
  env: CfEnv,
  tenantId: string,
  cfHostnameId: string,
  desiredHostname: string,
): Promise<DomainSyncResult | null> {
  const live = await getOrNull(client, env.zoneId, cfHostnameId);
  if (!live) return null; // CF lost the resource - caller falls through to register.
  if (live.hostname !== desiredHostname) return null;
  await tenantsRepository.setCustomHostnameState(tenantId, {
    cfHostnameId: live.id,
    customDomainStatus: live.status,
  });
  warnOnBlockedStatus(live.status, desiredHostname);
  return {
    status: "registered",
    cfHostnameId: live.id,
    cfStatus: live.status,
  };
}

async function registerNew(
  client: clients.cloudflare.CloudflareClient,
  env: CfEnv,
  tenantId: string,
  hostname: string,
  staleId: string | null,
): Promise<DomainSyncResult> {
  // Tenant white-label hosts route through the CF edge, so HTTP DCV
  // self-validates - the original, proven method. The config DCV default
  // (delegated/txt) is reserved for the BYO service-custom-domain feature.
  const created = await clients.cloudflare.createCustomHostname(
    client,
    env.zoneId,
    hostname,
    { sslMethod: clients.cloudflare.CF_HOSTNAME_SSL_METHOD.http },
  );
  let saved: boolean;
  try {
    saved = await tenantsRepository.setCustomHostnameState(tenantId, {
      cfHostnameId: created.id,
      customDomainStatus: created.status,
    });
  } catch (err) {
    // DB write threw; orphan the new CF resource so the next sync starts clean.
    await safeDelete(client, env.zoneId, created.id);
    throw err;
  }
  if (!saved) {
    // Row was soft-deleted between our read and write. Compensate the orphan
    // we just created at CF. Stale id (if any) is the soft-delete sync's job.
    await safeDelete(client, env.zoneId, created.id);
    return { status: "removed" };
  }
  if (staleId) await safeDelete(client, env.zoneId, staleId);
  warnOnBlockedStatus(created.status, hostname);
  return {
    status: "registered",
    cfHostnameId: created.id,
    cfStatus: created.status,
  };
}

// Admin "Re-verify" wrapper.
export async function reconcileTenantCustomHostname(
  tenantId: string,
): Promise<DomainSyncResult> {
  return syncTenantCustomHostname({ tenantId, previousCfHostnameId: null });
}

async function getOrNull(
  client: clients.cloudflare.CloudflareClient,
  zoneId: string,
  id: string,
): Promise<clients.cloudflare.CustomHostname | null> {
  try {
    return await clients.cloudflare.getCustomHostname(client, zoneId, id);
  } catch (err) {
    console.warn(
      `[tenant-domain] get failed cfHostnameId=${id}; treating as missing`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

function warnOnBlockedStatus(
  status: CustomHostnameStatus,
  hostname: string,
): void {
  if (status === "blocked" || status === "pending_blocked") {
    console.warn(
      `[tenant-domain] CF flagged hostname=${hostname} status=${status}`,
    );
  }
}

async function safeDelete(
  client: clients.cloudflare.CloudflareClient,
  zoneId: string,
  id: string,
): Promise<boolean> {
  try {
    await clients.cloudflare.deleteCustomHostname(client, zoneId, id);
    return true;
  } catch (err) {
    // CF returns 404 once the resource is already gone (manual ops, prior
    // sync). Treat as success so the caller can clear the DB pointer; without
    // this, every subsequent sync re-tries DELETE forever.
    if (
      err instanceof clients.cloudflare.CloudflareHttpError &&
      err.status === HTTP_NOT_FOUND
    ) {
      return true;
    }
    console.error(
      `[tenant-domain] delete failed cfHostnameId=${id}`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}
