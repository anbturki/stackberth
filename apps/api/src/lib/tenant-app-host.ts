import { config } from "@aliturki/stackberth-common/config";
import {
  isPlatformTenant,
  TENANT_APP_ZONE_DEFAULT,
} from "@aliturki/stackberth-common/constants";

// Base domain a tenant's deployed apps hang off. The platform tenant (the
// operator's own, B2C) sits at the app zone apex (example.com), so its apps are
// <app>.example.com. External (B2B2C) tenants nest under their own portal
// subdomain (<tenant>.example.com) so an app URL matches the domain the
// customer already sees - <app>.<tenant>.example.com. Both resolve inside the
// same CF zone (example.com), so TENANT_APP_ZONE_ID covers the wildcard for
// either. Falls back to the app zone when the portal zone is unset.
//
// External-tenant app hosts are 2 labels deep (<app>.<tenant>.example.com),
// so the wildcard they need (*.<tenant>.example.com) is a second-level
// wildcard. CF Universal SSL covers only ONE wildcard level, but for tunnel
// reach the per-host edge cert is FREE
// via Cloudflare for SaaS custom hostnames (100/zone, works on the Free plan),
// issued in app-edge-cert.service.ts. So this 2-level scheme needs NO flattening and NO
// paid ACM - do not "fix" it by collapsing hosts to one label.
export function tenantAppBaseDomain(tenant: {
  id: string;
  slug: string;
}): string {
  const appZone = config.TENANT_APP_ZONE?.trim() || TENANT_APP_ZONE_DEFAULT;
  if (isPlatformTenant(tenant.id)) return appZone;
  const portalZone = config.TENANT_SUBDOMAIN_ZONE?.trim() || appZone;
  return `${tenant.slug}.${portalZone}`;
}
