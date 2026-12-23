import type { TenantRow } from "@stackberth/db";
import { config } from "stackberth-common/config";
import { TENANT_SUBDOMAIN_ZONE_DEFAULT } from "stackberth-common/constants";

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
