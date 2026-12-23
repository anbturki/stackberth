import { config } from "@aliturki/stackberth-common/config";
import { PLATFORM_ROOT_DOMAIN } from "@aliturki/stackberth-common/constants";
import { tenantsRepository } from "@aliturki/stackberth-db";

// Always-on host patterns. Loopback covers local dev; the platform root domain is
// the console (tenants live under it via custom domain or under TENANT_SUBDOMAIN_ZONE
// as a wildcard).
const STATIC_HOST_PATTERNS = [
  PLATFORM_ROOT_DOMAIN,
  "localhost:*",
  "127.0.0.1:*",
];

function splitCsv(value: string | undefined, fallback: string): string[] {
  return (value ?? fallback)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function tenantZoneWildcardHost(): string | null {
  const zone = config.TENANT_SUBDOMAIN_ZONE?.trim();
  return zone ? `*.${zone}` : null;
}

async function gatherCustomDomains(): Promise<string[]> {
  try {
    const hosts = await tenantsRepository.listCustomDomains();
    return Array.from(new Set(hosts));
  } catch (err) {
    console.warn(
      "[auth] custom-domain hydration failed; allowing platform + env hosts only",
      err instanceof Error ? err.message : err,
    );
    return [];
  }
}

export async function buildAllowedHosts(): Promise<string[]> {
  const extras = splitCsv(process.env.BETTER_AUTH_EXTRA_ALLOWED_HOSTS, "");
  const customDomains = await gatherCustomDomains();
  const zoneWildcard = tenantZoneWildcardHost();
  return [
    ...STATIC_HOST_PATTERNS,
    ...(zoneWildcard ? [zoneWildcard] : []),
    ...customDomains,
    ...extras,
  ];
}

// Trusted origins for CSRF / Origin-header checks. Better Auth supports
// wildcard patterns (https://*.zone), so a single entry covers every tenant
// subdomain. Custom-domain hydration happens at boot, same as buildAllowedHosts;
// new custom domains take effect after an api pod restart.
export async function buildTrustedOrigins(): Promise<string[]> {
  const envExtras = splitCsv(
    process.env.BETTER_AUTH_TRUSTED_ORIGINS,
    "http://localhost:3600",
  );
  const customDomains = await gatherCustomDomains();
  const zoneWildcard = tenantZoneWildcardHost();
  return [
    ...envExtras,
    `https://${PLATFORM_ROOT_DOMAIN}`,
    ...(zoneWildcard ? [`https://${zoneWildcard}`] : []),
    ...customDomains.map((d) => `https://${d}`),
  ];
}
