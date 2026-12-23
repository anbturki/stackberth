import type { CloudflareClient } from "./client";

// DCV delegation lets a customer add a single _acme-challenge CNAME to
// <hostname>.<uuid>.dcv.cloudflare.com so Cloudflare can auto-issue + auto-renew
// the SaaS cert forever. The zone-level delegation identifier is read here.
// Needs an SSL and Certificates read token on the zone.
// https://developers.cloudflare.com/api/resources/dcv_delegation/methods/get/
export type DcvDelegation = {
  uuid?: string;
};

export async function getDcvDelegationUuid(
  client: CloudflareClient,
  zoneId: string,
): Promise<string | undefined> {
  const result = await client.request<DcvDelegation>(
    `/zones/${zoneId}/dcv_delegation/uuid`,
  );
  return result.uuid;
}
