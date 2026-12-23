import { config } from "@aliturki/stackberth-common/config";
import { TENANT_APP_ZONE_DEFAULT } from "@aliturki/stackberth-common/constants";

// Public hostname a host cluster's API server answers on when its reach mode is
// cf-tunnel-access. The tunnel routes this hostname to the in-cluster API
// server; an Access application in front of it admits only the console's
// service token.
//
// Keyed on the cluster id, not the slug: slugs are unique per-tenant only
// (host_cluster_tenant_slug_uidx), so two tenants sharing a slug would claim the
// same hostname. The id is a globally unique cuid2 and this host is never shown
// to a user - it lives in a stored kubeconfig.
//
// Flattened to one label under the registrable apex for the same reason
// deriveRegistryHost is: CF Universal SSL covers a single wildcard level, so a
// one-label host needs no per-host custom hostname certificate.
export function apiserverTunnelHost(cluster: { id: string }): string {
  const zone = config.TENANT_APP_ZONE?.trim() || TENANT_APP_ZONE_DEFAULT;
  const [sub, ...apex] = zone.split(".");
  if (apex.length < 2) return `k8s-${cluster.id}.${zone}`;
  return `k8s-${cluster.id}-${sub}.${apex.join(".")}`;
}
