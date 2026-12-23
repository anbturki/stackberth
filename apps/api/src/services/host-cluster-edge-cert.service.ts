import { CLUSTER_REACH_MODE } from "@aliturki/stackberth-common/constants";
import { NETWORK_SCOPES } from "@aliturki/stackberth-common/schemas";
import {
  environmentsRepository,
  type HostClusterRow,
  organizationsRepository,
  servicesRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { ensureAppEdgeCert } from "./app-edge-cert.service";
import { buildIngressHost } from "./service-deploy.service";

const LOG_PREFIX = "[host-cluster-edge-cert]";

// ensureAppEdgeCert (the per-host CF custom hostname that lets a tunnel-reach
// cluster serve valid edge TLS for a 2-level app host) fires only on deploy. So
// a cluster flipped TO tunnel reach AFTER its public apps were already deployed
// leaves those apps with no edge cert - their HTTPS URL fails the handshake
// until each is redeployed. This reconciles every active public app host in the
// cluster's tenant so the reach flip is self-healing. Best-effort + idempotent
// (ensureAppEdgeCert no-ops when the custom hostname already exists); mirrors
// the boot/attach/detach reconciliation the per-cluster informers use.
// Returns the number of app hosts reconciled (0 for non-tunnel reach).
export async function reconcileHostClusterEdgeCerts(
  cluster: HostClusterRow,
): Promise<number> {
  if (cluster.reachMode !== CLUSTER_REACH_MODE.tunnel) return 0;
  const tenant = await tenantsRepository.getById(cluster.tenantId);
  if (!tenant) return 0;

  let reconciled = 0;
  const orgs = await organizationsRepository.listByTenant(tenant.id);
  for (const org of orgs) {
    const services = await servicesRepository.listByOrg(org.id);
    for (const svc of services) {
      if (svc.networkScope !== NETWORK_SCOPES.PUBLIC) continue;
      const envs = await environmentsRepository.listByProject(svc.projectId);
      for (const env of envs) {
        const host = buildIngressHost(svc.slug, tenant, env.slug);
        await ensureAppEdgeCert(tenant.id, host).catch((err: unknown) =>
          console.warn(`${LOG_PREFIX} ensure failed`, {
            host,
            err: errorMessage(err),
          }),
        );
        reconciled += 1;
      }
    }
  }
  return reconciled;
}
