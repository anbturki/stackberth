import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { type HttpProbe, probeHttp } from "../lib/http-probe";
import { serviceService } from "./service.service";

export type ServiceProbeResponse = {
  checkedAt: string;
  serviceId: string;
  // False for project/workspace-scoped services: they synthesize no Ingress, so
  // there is no public address to probe (probes is empty, not a failed check).
  exposed: boolean;
  url: string | null;
  probes: HttpProbe[];
};

// Actively probe a service's public endpoint. getDetail is org-scoped (throws
// NotFound for another org's id) and owns the single URL derivation; the probe
// itself runs through the shared SSRF-guarded primitive.
export async function probeServiceEndpoint(
  orgId: OrgId,
  serviceId: string,
): Promise<ServiceProbeResponse> {
  const detail = await serviceService.getDetail(orgId, serviceId);
  if (!detail.url) {
    return {
      checkedAt: new Date().toISOString(),
      serviceId,
      exposed: false,
      url: null,
      probes: [],
    };
  }
  const targets = probeTargets(detail.url, detail.healthCheckPath);
  const probes = await Promise.all(targets.map(probeHttp));
  return {
    checkedAt: new Date().toISOString(),
    serviceId,
    exposed: true,
    url: detail.url,
    probes,
  };
}

// Root URL always; plus the configured health path when it is a distinct path
// (the DB constrains healthCheckPath to start with "/").
function probeTargets(url: string, healthCheckPath: string | null): string[] {
  const path = healthCheckPath?.trim();
  if (!path || path === "/") return [url];
  return [url, `${url}${path}`];
}
