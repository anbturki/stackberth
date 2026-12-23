import { config } from "@aliturki/stackberth-common/config";
import {
  PLATFORM_CONSOLE_HOST,
  PLATFORM_CONSOLE_LABELS,
  PLATFORM_ROOT_DOMAIN,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { RESERVED_TENANT_SLUGS } from "@aliturki/stackberth-common/schemas";
import { type TenantRow, tenantsRepository } from "@aliturki/stackberth-db";

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 5000;

type CacheEntry = { value: TenantRow | null; expiresAt: number };
const cache = new Map<string, CacheEntry>();

// Degrade to "unknown tenant" on DB blip; don't 500 every request.
async function safeLookup(
  fn: () => Promise<TenantRow | null>,
): Promise<TenantRow | null> {
  try {
    return await fn();
  } catch (err) {
    console.error("[tenant-resolver] lookup failed", err);
    return null;
  }
}

// Map iteration order is insertion order; deleting + re-setting on each
// access promotes the entry, giving true LRU eviction at the size cap.
function getCached(key: string): TenantRow | null | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt < Date.now()) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, hit);
  return hit.value;
}

function setCached(key: string, value: TenantRow | null): void {
  if (cache.has(key)) cache.delete(key);
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const lower = raw.toLowerCase().trim();
  if (!lower) return null;
  const noPort = lower.split(":")[0];
  return noPort || null;
}

// Tenant-subdomain zone is the live env-driven root the sync service writes
// records under (TENANT_SUBDOMAIN_ZONE). PLATFORM_ROOT_DOMAIN (example.com) is
// always kept in the suffix list too, so apex `*.example.com` tenant
// subdomains resolve alongside the env zone.
function tenantSubdomainSuffixes(): string[] {
  const zone = config.TENANT_SUBDOMAIN_ZONE?.trim();
  const list = [`.${PLATFORM_ROOT_DOMAIN}`];
  if (zone && zone !== PLATFORM_ROOT_DOMAIN) list.unshift(`.${zone}`);
  return list;
}

const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

// The platform console itself: localhost, the apex console host, and the
// reserved console label (dev) under any tenant-subdomain zone. These resolve
// to the platform tenant, never a tenant subdomain - so this check must run
// before the subdomain-suffix logic.
function isPlatformConsoleHost(host: string): boolean {
  if (LOCAL_HOSTS.has(host) || host === PLATFORM_CONSOLE_HOST) return true;
  for (const suffix of tenantSubdomainSuffixes()) {
    for (const label of PLATFORM_CONSOLE_LABELS) {
      if (host === `${label}${suffix}`) return true;
    }
  }
  return false;
}

const platformLookup = () =>
  safeLookup(() => tenantsRepository.getById(PLATFORM_TENANT_ID));

async function resolveSubdomain(
  host: string,
  suffix: string,
): Promise<TenantRow | null> {
  const label = host.slice(0, -suffix.length);
  // A label containing a dot is a multi-level subdomain we don't own.
  if (!label || label.includes(".") || RESERVED_TENANT_SLUGS.has(label)) {
    return null;
  }
  // The label IS the tenant's `subdomain` column (mutable, what the sync
  // service writes to CF). Slug stays immutable and is only used as the
  // fallback subdomain when the tenant left the field unset on create.
  const bySub = await safeLookup(() => tenantsRepository.getBySubdomain(label));
  if (bySub) return bySub;
  return safeLookup(() => tenantsRepository.getBySlug(label));
}

export async function resolveTenantByHost(
  rawHost: string | null | undefined,
): Promise<TenantRow | null> {
  const host = normalizeHost(rawHost);
  if (!host) return null;

  const cached = getCached(host);
  if (cached !== undefined) return cached;

  if (isPlatformConsoleHost(host)) {
    const row = await platformLookup();
    if (row) setCached(host, row);
    return row;
  }

  for (const suffix of tenantSubdomainSuffixes()) {
    if (host.endsWith(suffix)) {
      const row = await resolveSubdomain(host, suffix);
      setCached(host, row);
      return row;
    }
  }

  const row = await safeLookup(() => tenantsRepository.getByCustomDomain(host));
  setCached(host, row);
  return row;
}

// Direct platform-tenant fetch by slug, independent of any hostname. Use this
// when you want the platform row regardless of how the request arrived (e.g.
// proxy fallback for unknown hosts). Resolving by hostname needs the
// custom_domain row to be in sync; this never touches host strings.
export async function getPlatformTenant(): Promise<TenantRow | null> {
  return platformLookup();
}

export function invalidateTenantHost(rawHost: string): void {
  const host = normalizeHost(rawHost);
  if (host) cache.delete(host);
}

export function clearTenantResolverCache(): void {
  cache.clear();
}
