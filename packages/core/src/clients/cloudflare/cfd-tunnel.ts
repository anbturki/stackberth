import type { CloudflareClient } from "./client";
import { CloudflareHttpError, hasCloudflareErrorCode } from "./types";

// Remotely-managed Cloudflare Tunnel (cloudflared) CRUD. Used only for
// reachMode=tunnel host clusters: create the tunnel, fetch the connector token
// (fed to the in-cluster cloudflared), push the ingress config, delete on
// cluster teardown.
//
// config_src="cloudflare" is what makes the tunnel remotely-managed: the
// ingress config lives in Cloudflare (set via PUT .../configurations) instead
// of a local config.yaml, and tunnel_secret is omitted (that field is for
// locally-managed tunnels only).
// https://developers.cloudflare.com/api/resources/zero_trust/subresources/tunnels/subresources/cloudflared/methods/create/

export const CFD_TUNNEL_CONFIG_SRCS = ["local", "cloudflare"] as const;
export type CfdTunnelConfigSrc = (typeof CFD_TUNNEL_CONFIG_SRCS)[number];
export const CFD_TUNNEL_CONFIG_SRC = Object.fromEntries(
  CFD_TUNNEL_CONFIG_SRCS.map((s) => [s, s]),
) as { readonly [S in CfdTunnelConfigSrc]: S };

export type CfdTunnel = {
  id: string;
  name: string;
  account_tag?: string;
  config_src?: CfdTunnelConfigSrc;
  status?: string;
  created_at?: string;
};

// One ingress rule. The final rule in the list must be a catch-all (a rule
// with a `service` and no `hostname`); cloudflared rejects a config whose last
// rule is hostname-scoped.
// https://developers.cloudflare.com/api/resources/zero_trust/subresources/tunnels/subresources/cloudflared/subresources/configurations/methods/update/
export type CfdTunnelIngressRule = {
  hostname?: string;
  service: string;
  path?: string;
  originRequest?: Record<string, unknown>;
};

export type CfdTunnelConfig = {
  ingress: CfdTunnelIngressRule[];
  "warp-routing"?: { enabled: boolean };
};

function tunnelBase(accountId: string): string {
  return `/accounts/${accountId}/cfd_tunnel`;
}

// POST /accounts/{account_id}/cfd_tunnel
export async function createCfdTunnel(
  client: CloudflareClient,
  accountId: string,
  name: string,
): Promise<CfdTunnel> {
  return client.request<CfdTunnel>(tunnelBase(accountId), {
    method: "POST",
    body: { name, config_src: CFD_TUNNEL_CONFIG_SRC.cloudflare },
  });
}

// Cloudflare's error code for "you already have a tunnel with this name". Its
// own connector matches the HTTP 409 this arrives with
// (cloudflared cfapi/tunnel.go: `case http.StatusConflict: return nil,
// ErrTunnelNameConflict`), but the create endpoint documents only 200 and 4XX
// and v4 can report a failure as 200 + success:false, so the code is the
// discriminator that holds down both paths and the status is a fallback.
const DUPLICATE_TUNNEL_NAME_ERROR_CODE = 1013;
const DUPLICATE_TUNNEL_NAME_HTTP_STATUS = 409;

export function isDuplicateCfdTunnelNameError(err: unknown): boolean {
  if (hasCloudflareErrorCode(err, DUPLICATE_TUNNEL_NAME_ERROR_CODE))
    return true;
  return (
    err instanceof CloudflareHttpError &&
    err.status === DUPLICATE_TUNNEL_NAME_HTTP_STATUS
  );
}

// per_page has no documented default and the response example ships 20, so an
// exact match could otherwise sit on an unreachable page 2.
const TUNNEL_LIST_PER_PAGE = "50";

// GET /accounts/{account_id}/cfd_tunnel?name=...&is_deleted=false
// is_deleted=false is load-bearing: deleted tunnels stay listable but release
// their name, so including them would adopt a dead tunnel.
// https://developers.cloudflare.com/api/resources/zero_trust/subresources/tunnels/subresources/cloudflared/methods/list/
export async function listCfdTunnelsByName(
  client: CloudflareClient,
  accountId: string,
  name: string,
): Promise<CfdTunnel[]> {
  const q = new URLSearchParams({
    name,
    is_deleted: "false",
    per_page: TUNNEL_LIST_PER_PAGE,
  });
  return client.request<CfdTunnel[]>(
    `${tunnelBase(accountId)}?${q.toString()}`,
  );
}

// GET /accounts/{account_id}/cfd_tunnel/{tunnel_id}/token
// Result is the base64url connector token string (the value cloudflared is run
// with). Returned raw, no envelope object.
export async function getCfdTunnelToken(
  client: CloudflareClient,
  accountId: string,
  tunnelId: string,
): Promise<string> {
  return client.request<string>(`${tunnelBase(accountId)}/${tunnelId}/token`);
}

// PUT /accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations
export async function putCfdTunnelConfiguration(
  client: CloudflareClient,
  accountId: string,
  tunnelId: string,
  config: CfdTunnelConfig,
): Promise<void> {
  await client.request<unknown>(
    `${tunnelBase(accountId)}/${tunnelId}/configurations`,
    { method: "PUT", body: { config } },
  );
}

export type DeleteCfdTunnelResult = "deleted" | "not_found";

// DELETE /accounts/{account_id}/cfd_tunnel/{tunnel_id}
// 404 swallowed for idempotency (cascade-clean on cluster teardown).
export async function deleteCfdTunnel(
  client: CloudflareClient,
  accountId: string,
  tunnelId: string,
): Promise<DeleteCfdTunnelResult> {
  try {
    await client.request<unknown>(`${tunnelBase(accountId)}/${tunnelId}`, {
      method: "DELETE",
    });
    return "deleted";
  } catch (e) {
    if (e instanceof CloudflareHttpError && e.status === 404) {
      return "not_found";
    }
    throw e;
  }
}
