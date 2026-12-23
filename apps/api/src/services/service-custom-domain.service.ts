import { config } from "@aliturki/stackberth-common/config";
import {
  CLUSTER_REACH_MODE,
  SERVICE_CUSTOM_DOMAIN_DCV_METHODS,
  SERVICE_CUSTOM_DOMAIN_STATUS,
  type ServiceCustomDomainStatus,
} from "@aliturki/stackberth-common/constants";
import {
  type OrgId,
  serviceCustomDomainStatusSchema,
  tenantCustomDomainSchema,
} from "@aliturki/stackberth-common/schemas";
import { cloudflare } from "@aliturki/stackberth-core/clients";
import {
  hostClustersRepository,
  organizationsRepository,
  type ServiceRow,
  servicesRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";
import { isUniqueViolation } from "../lib/db-errors";
import {
  BadRequestError,
  ConflictError,
  errorMessage,
  HttpError,
  NotFoundError,
} from "../lib/errors";
import { mapCfToCustomDomainStatus } from "./service-custom-domain-status.mapper";
import { buildIngressHost } from "./service-deploy.service";

const LOG_PREFIX = "[service-custom-domain]";
const CUSTOM_DOMAIN_UNIQUE_CONSTRAINT = "service_custom_domain_uidx";
const HTTP_NOT_FOUND = 404;
const HTTP_BAD_GATEWAY = 502;
const HTTP_SERVICE_UNAVAILABLE = 503;

export const CUSTOM_DOMAIN_RECORD_TYPES = ["CNAME", "TXT"] as const;
export type CustomDomainRecordType =
  (typeof CUSTOM_DOMAIN_RECORD_TYPES)[number];

// A product-neutral DNS record the customer adds at their own registrar. No
// Cloudflare wording - just the name/type/value triple they type in.
export type CustomDomainDnsRecord = {
  name: string;
  type: CustomDomainRecordType;
  value: string;
};

export type CustomDomainStatusResult = {
  status: ServiceCustomDomainStatus | null;
  records: CustomDomainDnsRecord[];
};

type CfEnv = { apiToken: string; zoneId: string };

// Same zone + token as app-edge-cert: BYO domains ride the tenant app zone,
// routed to the app origin through the tunnel.
export function readCustomDomainEnv(): CfEnv | null {
  const apiToken = config.CF_TUNNEL_API_TOKEN ?? config.CF_ACCOUNT_API_TOKEN;
  const zoneId = config.TENANT_APP_ZONE_ID;
  if (!apiToken || !zoneId) return null;
  return { apiToken, zoneId };
}

export const serviceCustomDomainService = {
  // Attach a BYO domain to an app: reach-gate, reserve-before-provision (the
  // partial-unique index is the one-active-claim boundary), then register the
  // Cloudflare-for-SaaS custom hostname pointed at the app's tunnel origin.
  async attach(
    orgId: OrgId,
    serviceId: string,
    hostname: string,
  ): Promise<ServiceRow> {
    const parsed = tenantCustomDomainSchema.safeParse(hostname);
    if (!parsed.success) {
      throw new BadRequestError(
        "Enter a valid domain like app.yourcompany.com.",
        "service.custom_domain.invalid",
      );
    }
    const domain = parsed.data;

    const service = await servicesRepository.getById(serviceId, orgId);
    if (!service) throw new NotFoundError("Service");

    const tenant = await resolveTenant(orgId);
    await requireTunnelReach(tenant.id);

    // Anti-abuse cap, checked before any edge-provider call. Only a net-new
    // claim grows the tenant total; re-pointing a service's existing domain
    // swaps one for one, so it never trips the quota.
    if (!service.customDomain) {
      await requireCustomDomainQuota(tenant.id);
    }

    const env = readCustomDomainEnv();
    if (!env) {
      console.error(`${LOG_PREFIX} unavailable: app zone token/id unset`);
      throw new HttpError(
        "Custom domains aren't available right now. Contact the platform admin.",
        HTTP_SERVICE_UNAVAILABLE,
        "service.custom_domain.unavailable",
      );
    }

    const client = cloudflare.createCloudflareClient(env.apiToken);

    if (service.customDomain === domain && service.customDomainCfHostnameId) {
      return service;
    }
    // Changing to a new domain: tear down the old claim first.
    if (service.customDomain && service.customDomain !== domain) {
      await removeRegistration(client, env, service);
    }

    await reserveClaim(orgId, serviceId, domain);

    const originHost = buildIngressHost(service.slug, tenant);
    let created: cloudflare.CustomHostname;
    try {
      created = await cloudflare.createCustomHostname(
        client,
        env.zoneId,
        domain,
        {
          customOriginServer: originHost,
          customMetadata: { orgId, serviceId },
        },
      );
    } catch (err) {
      await clearColumns(orgId, serviceId).catch(() => {});
      console.error(
        `${LOG_PREFIX} provision failed`,
        { serviceId, domain },
        errorMessage(err),
      );
      throw new HttpError(
        "We couldn't set up that domain. Please try again.",
        HTTP_BAD_GATEWAY,
        "service.custom_domain.provision_failed",
      );
    }

    const status = mapCfToCustomDomainStatus(
      created.status,
      created.ssl?.status,
    );
    const updated = await servicesRepository.update(serviceId, orgId, {
      customDomainCfHostnameId: created.id,
      customDomainStatus: status,
    });
    if (!updated) {
      await safeDeleteHostname(client, env.zoneId, created.id);
      throw new NotFoundError("Service");
    }
    console.info(`${LOG_PREFIX} attached`, {
      serviceId,
      domain,
      id: created.id,
      status,
    });
    return updated;
  },

  // Remove the BYO domain: delete the Cloudflare hostname first, then clear the
  // columns. Best-effort - tolerates an already-gone hostname and a
  // Cloudflare misconfig so the claim can always be released.
  async remove(orgId: OrgId, serviceId: string): Promise<void> {
    const service = await servicesRepository.getById(serviceId, orgId);
    if (!service) return;
    if (!service.customDomain && !service.customDomainCfHostnameId) return;

    const env = readCustomDomainEnv();
    if (env) {
      const client = cloudflare.createCloudflareClient(env.apiToken);
      await removeRegistration(client, env, service);
      return;
    }
    console.warn(
      `${LOG_PREFIX} clearing columns without hostname delete (app zone token unset)`,
      { serviceId, id: service.customDomainCfHostnameId },
    );
    await clearColumns(orgId, serviceId);
  },

  // The stored status plus the DNS records the customer must add: the routing
  // CNAME, and the DCV / ownership records read live from Cloudflare (or the
  // one-time delegated _acme-challenge CNAME when Cloudflare hasn't surfaced
  // validation records yet). Falls back to the stored status if the live read
  // fails, so the view never breaks on a transient Cloudflare error.
  async getStatus(
    orgId: OrgId,
    serviceId: string,
  ): Promise<CustomDomainStatusResult> {
    const service = await servicesRepository.getById(serviceId, orgId);
    if (!service) throw new NotFoundError("Service");
    if (!service.customDomain) return { status: null, records: [] };

    const records: CustomDomainDnsRecord[] = [];
    const routingTarget = config.SERVICE_CUSTOM_DOMAIN_CNAME_TARGET;
    if (routingTarget) {
      records.push({
        name: service.customDomain,
        type: "CNAME",
        value: routingTarget,
      });
    }

    // The column is plain text; narrow the stored value through the schema
    // rather than trust it blindly (unknown values read as no-status).
    const stored = serviceCustomDomainStatusSchema.safeParse(
      service.customDomainStatus,
    );
    let status: ServiceCustomDomainStatus | null = stored.success
      ? stored.data
      : null;
    const env = readCustomDomainEnv();
    if (env && service.customDomainCfHostnameId) {
      const client = cloudflare.createCloudflareClient(env.apiToken);
      const live = await cloudflare
        .getCustomHostname(client, env.zoneId, service.customDomainCfHostnameId)
        .catch((err: unknown) => {
          console.warn(
            `${LOG_PREFIX} live status read failed`,
            { serviceId },
            errorMessage(err),
          );
          return null;
        });
      if (live) {
        status = mapCfToCustomDomainStatus(live.status, live.ssl?.status);
        records.push(
          ...(await validationRecords(client, env, service.customDomain, live)),
        );
        appendOwnershipRecord(records, live);
      }
    }
    return { status, records };
  },
};

// Poll one registered domain and persist any status transition. Called by the
// status reconciler under a shared client; returns the mapped status.
export async function refreshCustomDomainStatus(
  service: ServiceRow,
  client: cloudflare.CloudflareClient,
  zoneId: string,
): Promise<ServiceCustomDomainStatus | null> {
  if (!service.customDomainCfHostnameId) return null;
  const live = await cloudflare.getCustomHostname(
    client,
    zoneId,
    service.customDomainCfHostnameId,
  );
  const next = mapCfToCustomDomainStatus(live.status, live.ssl?.status);
  if (next === SERVICE_CUSTOM_DOMAIN_STATUS.ERROR) {
    console.warn(`${LOG_PREFIX} verification failed`, {
      serviceId: service.id,
      domain: service.customDomain,
      hostnameStatus: live.status,
      sslStatus: live.ssl?.status,
      verificationErrors: live.verification_errors,
      validationErrors: live.ssl?.validation_errors?.map((e) => e.message),
    });
  }
  if (next !== service.customDomainStatus) {
    await servicesRepository.update(service.id, service.organizationId, {
      customDomainStatus: next,
    });
  }
  return next;
}

async function resolveTenant(
  orgId: OrgId,
): Promise<{ id: string; slug: string }> {
  const org = await organizationsRepository.getById(orgId);
  const tenant = org ? await tenantsRepository.getById(org.tenantId) : null;
  if (!tenant) throw new NotFoundError("Tenant");
  return tenant;
}

async function requireTunnelReach(tenantId: string): Promise<void> {
  const cluster = await hostClustersRepository.getActiveByTenant(tenantId);
  if (!cluster || cluster.reachMode !== CLUSTER_REACH_MODE.tunnel) {
    throw new BadRequestError(
      "Custom domains aren't available for this app's current network setup. Contact your platform administrator to enable them.",
      "service.custom_domain.reach_required",
    );
  }
}

async function requireCustomDomainQuota(tenantId: string): Promise<void> {
  const max = config.SERVICE_CUSTOM_DOMAIN_MAX_PER_TENANT;
  const active =
    await servicesRepository.countActiveCustomDomainsByTenant(tenantId);
  if (active >= max) {
    throw new BadRequestError(
      `You've reached the limit of ${max} custom domains. Remove one before adding another.`,
      "service.custom_domain.quota_exceeded",
    );
  }
}

async function reserveClaim(
  orgId: OrgId,
  serviceId: string,
  domain: string,
): Promise<void> {
  try {
    await servicesRepository.update(serviceId, orgId, {
      customDomain: domain,
      customDomainCfHostnameId: null,
      customDomainStatus: SERVICE_CUSTOM_DOMAIN_STATUS.PENDING_DNS,
    });
  } catch (err) {
    if (isUniqueViolation(err, CUSTOM_DOMAIN_UNIQUE_CONSTRAINT)) {
      throw new ConflictError(
        "That domain is already in use.",
        "service.custom_domain.taken",
      );
    }
    throw err;
  }
}

async function removeRegistration(
  client: cloudflare.CloudflareClient,
  env: CfEnv,
  service: ServiceRow,
): Promise<void> {
  if (service.customDomainCfHostnameId) {
    await safeDeleteHostname(
      client,
      env.zoneId,
      service.customDomainCfHostnameId,
    );
  }
  await clearColumns(service.organizationId, service.id);
}

async function clearColumns(orgId: OrgId, serviceId: string): Promise<void> {
  await servicesRepository.update(serviceId, orgId, {
    customDomain: null,
    customDomainCfHostnameId: null,
    customDomainStatus: null,
  });
}

// Cloudflare answers 404 once the hostname is already gone (manual ops, a prior
// remove); treat that as success so the claim can always be released.
async function safeDeleteHostname(
  client: cloudflare.CloudflareClient,
  zoneId: string,
  id: string,
): Promise<void> {
  try {
    await cloudflare.deleteCustomHostname(client, zoneId, id);
  } catch (err) {
    if (
      err instanceof cloudflare.CloudflareHttpError &&
      err.status === HTTP_NOT_FOUND
    ) {
      return;
    }
    console.warn(
      `${LOG_PREFIX} hostname delete failed`,
      { id },
      errorMessage(err),
    );
  }
}

async function validationRecords(
  client: cloudflare.CloudflareClient,
  env: CfEnv,
  domain: string,
  live: cloudflare.CustomHostname,
): Promise<CustomDomainDnsRecord[]> {
  const fromCf = (live.ssl?.validation_records ?? [])
    .map(sslRecordToDnsRecord)
    .filter((r): r is CustomDomainDnsRecord => r !== null);
  if (fromCf.length > 0) return fromCf;

  // Cloudflare hasn't surfaced validation records yet: for delegated DCV, the
  // one-time _acme-challenge CNAME is derivable from the zone delegation uuid.
  if (
    config.SERVICE_CUSTOM_DOMAIN_DCV_METHOD !==
    SERVICE_CUSTOM_DOMAIN_DCV_METHODS.DELEGATED
  ) {
    return [];
  }
  const uuid = await cloudflare
    .getDcvDelegationUuid(client, env.zoneId)
    .catch(() => undefined);
  if (!uuid) return [];
  return [
    {
      name: `_acme-challenge.${domain}`,
      type: "CNAME",
      value: `${domain}.${uuid}.dcv.cloudflare.com`,
    },
  ];
}

function sslRecordToDnsRecord(
  record: cloudflare.CustomHostnameSslValidationRecord,
): CustomDomainDnsRecord | null {
  if (record.cname && record.cname_target) {
    return { name: record.cname, type: "CNAME", value: record.cname_target };
  }
  if (record.txt_name && record.txt_value) {
    return { name: record.txt_name, type: "TXT", value: record.txt_value };
  }
  return null;
}

function appendOwnershipRecord(
  records: CustomDomainDnsRecord[],
  live: cloudflare.CustomHostname,
): void {
  const ownership = live.ownership_verification;
  if (!ownership) return;
  const type = ownership.type.toUpperCase();
  if (type !== "CNAME" && type !== "TXT") return;
  records.push({ name: ownership.name, type, value: ownership.value });
}
