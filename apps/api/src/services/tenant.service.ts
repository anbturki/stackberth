import * as tenantSvc from "@aliturki/stackberth-auth/tenant";
import { config } from "@aliturki/stackberth-common/config";
import {
  PLATFORM_CONSOLE_HOST,
  PLATFORM_ROOT_DOMAIN,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import {
  type CreateTenantInput,
  deriveTenantSlug,
  RESERVED_TENANT_SLUGS,
  type UpdateTenantInput,
} from "@aliturki/stackberth-common/schemas";
import {
  notifyTenantChanged,
  type TenantRow,
  tenantKeyringRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";
import { isUniqueViolation } from "../lib/db-errors";
import { BadRequestError, ConflictError, NotFoundError } from "../lib/errors";
import { createWithUniqueSlug } from "../lib/slug";
import { syncTenantCustomHostname } from "./tenant-domain-sync.service";
import {
  syncTenantSubdomain,
  tenantSubdomainHost,
} from "./tenant-subdomain-sync.service";

const SLUG_CONSTRAINT = "tenant_slug_uidx";
const CUSTOM_DOMAIN_CONSTRAINT = "tenant_custom_domain_uidx";
const SUBDOMAIN_CONSTRAINT = "tenant_subdomain_uidx";

function hostsFor(row: TenantRow): string[] {
  const hosts: string[] = [
    row.id === PLATFORM_TENANT_ID
      ? PLATFORM_CONSOLE_HOST
      : `${row.slug}.${PLATFORM_ROOT_DOMAIN}`,
  ];
  if (row.subdomain) {
    const subHost = tenantSubdomainHost(row.subdomain);
    if (subHost) hosts.push(subHost);
  }
  if (row.customDomain) hosts.push(row.customDomain);
  return hosts;
}

// Console origin (scheme + host) a user of this tenant browses. The platform
// tenant reads the configured public origin: the PLATFORM_CONSOLE_HOST constant
// is prod-only (`example.com`) while dev serves `dev.example.com`, so the
// constant would send dev users to prod. A reseller tenant uses its own custom
// domain / subdomain (env-agnostic real hosts), falling back to `{slug}.{root}`.
export function tenantConsoleOrigin(row: TenantRow): string {
  if (row.id === PLATFORM_TENANT_ID) {
    const web =
      config.STACKBERTH_PUBLIC_ORIGIN ?? `https://${PLATFORM_CONSOLE_HOST}`;
    return web.replace(/\/+$/, "");
  }
  const host =
    row.customDomain ??
    (row.subdomain ? tenantSubdomainHost(row.subdomain) : null) ??
    `${row.slug}.${PLATFORM_ROOT_DOMAIN}`;
  return `https://${host}`;
}

function invalidateAndNotify(hosts: string[]): void {
  for (const host of hosts) {
    tenantSvc.invalidateTenantHost(host);
  }
  void notifyTenantChanged({ hosts });
}

// Fire-and-forget sync. Sequencing + diff detection happen inside the sync
// (under a global advisory lock); callers just need to nudge after a mutation.
function fireSyncDomain(
  tenantId: string,
  previousCfHostnameId: string | null,
): void {
  void syncTenantCustomHostname({ tenantId, previousCfHostnameId }).catch(
    (err) => {
      console.warn(
        "[tenant-domain] sync failed",
        err instanceof Error ? err.message : err,
      );
    },
  );
}

function fireSyncSubdomain(
  tenantId: string,
  previousCfDnsRecordId: string | null,
): void {
  void syncTenantSubdomain({ tenantId, previousCfDnsRecordId }).catch((err) => {
    console.warn(
      "[tenant-subdomain] sync failed",
      err instanceof Error ? err.message : err,
    );
  });
}

export const tenantService = {
  async listAll(): Promise<TenantRow[]> {
    return tenantsRepository.listAll();
  },

  async getById(id: string): Promise<TenantRow> {
    const row = await tenantsRepository.getById(id);
    if (!row) throw new NotFoundError("Tenant");
    return row;
  },

  async create(input: CreateTenantInput): Promise<TenantRow> {
    const base = deriveTenantSlug(input.displayName);
    // Subdomain defaults to the (final, collision-resolved) slug; explicit
    // input.subdomain overrides. The unique index has its own retry path below.
    try {
      const row = await createWithUniqueSlug({
        base,
        slugConstraint: SLUG_CONSTRAINT,
        reserved: RESERVED_TENANT_SLUGS,
        tryCreate: (slug) =>
          tenantsRepository.create({
            slug,
            displayName: input.displayName,
            logoUrl: input.logoUrl ?? null,
            primaryColor: input.primaryColor ?? null,
            secondaryColor: input.secondaryColor ?? null,
            customDomain: input.customDomain ?? null,
            subdomain: input.subdomain ?? slug,
            hostClusterId: input.hostClusterId ?? null,
            whiteLabel: input.whiteLabel ?? false,
            allowSelfServeSignup: input.allowSelfServeSignup ?? false,
          }),
      });
      // Provision the tenant's root key (registry signing + future purposes
      // derive from it). Idempotent; also serves as backfill for older rows.
      await tenantKeyringRepository.getOrCreate(row.id);
      invalidateAndNotify(hostsFor(row));
      if (row.customDomain) fireSyncDomain(row.id, null);
      if (row.subdomain) fireSyncSubdomain(row.id, null);
      return row;
    } catch (err) {
      if (isUniqueViolation(err, CUSTOM_DOMAIN_CONSTRAINT)) {
        throw new ConflictError(
          "custom domain already attached to another tenant",
          "tenant.custom_domain_conflict",
        );
      }
      if (isUniqueViolation(err, SUBDOMAIN_CONSTRAINT)) {
        throw new ConflictError(
          "subdomain already in use by another tenant",
          "tenant.subdomain_conflict",
        );
      }
      throw err;
    }
  },

  async update(id: string, patch: UpdateTenantInput): Promise<TenantRow> {
    const before = await tenantsRepository.getById(id);
    if (!before) throw new NotFoundError("Tenant");
    let row: TenantRow | null;
    try {
      row = await tenantsRepository.update(id, patch);
    } catch (err) {
      if (isUniqueViolation(err, CUSTOM_DOMAIN_CONSTRAINT)) {
        throw new ConflictError(
          "custom domain already attached to another tenant",
          "tenant.custom_domain_conflict",
        );
      }
      if (isUniqueViolation(err, SUBDOMAIN_CONSTRAINT)) {
        throw new ConflictError(
          "subdomain already in use by another tenant",
          "tenant.subdomain_conflict",
        );
      }
      throw err;
    }
    if (!row) throw new NotFoundError("Tenant");
    const hosts = hostsFor(row);
    if (before.customDomain && before.customDomain !== row.customDomain) {
      hosts.push(before.customDomain);
    }
    if (before.subdomain && before.subdomain !== row.subdomain) {
      const oldHost = tenantSubdomainHost(before.subdomain);
      if (oldHost) hosts.push(oldHost);
    }
    invalidateAndNotify(hosts);
    const domainChanged = before.customDomain !== row.customDomain;
    const needsHealing = !!row.customDomain && !row.cfHostnameId;
    if (domainChanged || needsHealing) {
      fireSyncDomain(row.id, before.cfHostnameId);
    }
    const subdomainChanged = before.subdomain !== row.subdomain;
    const subdomainNeedsHealing = !!row.subdomain && !row.cfDnsRecordId;
    if (subdomainChanged || subdomainNeedsHealing) {
      fireSyncSubdomain(row.id, before.cfDnsRecordId);
    }
    return row;
  },

  async softDelete(id: string): Promise<void> {
    if (id === PLATFORM_TENANT_ID) {
      throw new BadRequestError(
        "the platform tenant cannot be deleted",
        "tenant.cannot_delete_platform",
      );
    }
    const before = await tenantsRepository.getById(id);
    const ok = await tenantsRepository.softDelete(id);
    if (!ok) throw new NotFoundError("Tenant");
    if (before) {
      invalidateAndNotify(hostsFor(before));
      if (before.cfHostnameId) fireSyncDomain(before.id, before.cfHostnameId);
      if (before.cfDnsRecordId) {
        fireSyncSubdomain(before.id, before.cfDnsRecordId);
      }
    }
  },
};
