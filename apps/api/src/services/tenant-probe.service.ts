import type { TenantRow } from "@aliturki/stackberth-db";
import { type HttpProbe, probeHttp } from "../lib/http-probe";
import { tenantCustomDomainUrl, tenantSubdomainUrl } from "../lib/tenant-url";

export const PROBE_KINDS = ["subdomain", "customDomain"] as const;
export type ProbeKind = (typeof PROBE_KINDS)[number];

export type ProbeResult = HttpProbe & { kind: ProbeKind };

export type TenantProbeResponse = {
  checkedAt: string;
  probes: ProbeResult[];
};

export async function probeTenantDomains(
  tenant: TenantRow,
): Promise<TenantProbeResponse> {
  const targets: Array<{ kind: ProbeKind; url: string }> = [
    { kind: "subdomain", url: tenantSubdomainUrl(tenant) },
  ];
  const customUrl = tenantCustomDomainUrl(tenant);
  if (customUrl) targets.push({ kind: "customDomain", url: customUrl });
  const probes = await Promise.all(
    targets.map(async (t) => ({ kind: t.kind, ...(await probeHttp(t.url)) })),
  );
  return { checkedAt: new Date().toISOString(), probes };
}
