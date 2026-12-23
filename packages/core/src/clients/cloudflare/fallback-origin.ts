import type { CloudflareClient } from "./client";

// Zone-level fallback origin: where requests to custom hostnames are sent when
// no per-hostname custom_origin_server is set. One per zone. Set once at ops
// time (points at the app tunnel path); read for drift/doctor checks.
// GET/PUT https://developers.cloudflare.com/api/resources/custom_hostnames/subresources/fallback_origin/methods/get/
// https://developers.cloudflare.com/api/resources/custom_hostnames/subresources/fallback_origin/methods/update/
export type FallbackOriginStatus =
  | "initializing"
  | "pending_deployment"
  | "pending_deletion"
  | "active"
  | "deployment_timed_out"
  | "deletion_timed_out";

export type FallbackOrigin = {
  origin?: string;
  status?: FallbackOriginStatus;
  errors?: string[];
  created_at?: string;
  updated_at?: string;
};

function fallbackOriginPath(zoneId: string): string {
  return `/zones/${zoneId}/custom_hostnames/fallback_origin`;
}

export async function getFallbackOrigin(
  client: CloudflareClient,
  zoneId: string,
): Promise<FallbackOrigin> {
  return client.request<FallbackOrigin>(fallbackOriginPath(zoneId));
}

export async function setFallbackOrigin(
  client: CloudflareClient,
  zoneId: string,
  origin: string,
): Promise<FallbackOrigin> {
  return client.request<FallbackOrigin>(fallbackOriginPath(zoneId), {
    method: "PUT",
    body: { origin },
  });
}
