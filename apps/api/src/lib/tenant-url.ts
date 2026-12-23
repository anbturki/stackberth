import { config } from "@aliturki/stackberth-common/config";
import { TENANT_SUBDOMAIN_ZONE_DEFAULT } from "@aliturki/stackberth-common/constants";
import type { TenantRow } from "@aliturki/stackberth-db";

export function tenantSubdomainUrl(row: TenantRow): string {
  const zone =
    config.TENANT_SUBDOMAIN_ZONE?.trim() || TENANT_SUBDOMAIN_ZONE_DEFAULT;
  return `https://${row.subdomain ?? row.slug}.${zone}`;
}

export function tenantCustomDomainUrl(row: TenantRow): string | null {
  return row.customDomain ? `https://${row.customDomain}` : null;
}

export function tenantPrimaryUrl(row: TenantRow): string {
  return tenantCustomDomainUrl(row) ?? tenantSubdomainUrl(row);
}
