import { createAccessTokenProvider } from "./access-tokens";
import { type AclModule, aclModule } from "./acl";
import { type AuthKeysModule, authKeysModule } from "./auth-keys";
import { type DevicesModule, devicesModule } from "./devices";
import { type OAuthClientsModule, oauthClientsModule } from "./oauth-clients";
import {
  type RawRequestInit,
  type RawResponse,
  TAILSCALE_API_BASE,
  TailscaleHttpError,
  type TailscaleRequestContext,
} from "./types";

const REQUEST_TIMEOUT_MS = 8_000;

export type TailscaleClient = TailscaleRequestContext & {
  acl: AclModule;
  authKeys: AuthKeysModule;
  devices: DevicesModule;
  oauthClients: OAuthClientsModule;
};

export function createTailscaleClient(opts: {
  clientId: string;
  clientSecret: string;
  tailnet: string;
}): TailscaleClient {
  const tokens = createAccessTokenProvider({
    clientId: opts.clientId,
    clientSecret: opts.clientSecret,
  });

  async function request(
    path: string,
    init: RawRequestInit = {},
  ): Promise<RawResponse> {
    const token = await tokens.get();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: init.accept ?? "application/json",
      ...(init.headers ?? {}),
    };
    if (init.contentType) headers["Content-Type"] = init.contentType;
    const res = await fetch(`${TAILSCALE_API_BASE}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new TailscaleHttpError(
        res.status,
        init.method ?? "GET",
        path,
        text,
      );
    }
    return { status: res.status, headers: res.headers, text };
  }

  const ctx: TailscaleRequestContext = { tailnet: opts.tailnet, request };
  return {
    ...ctx,
    acl: aclModule(ctx),
    authKeys: authKeysModule(ctx),
    devices: devicesModule(ctx),
    oauthClients: oauthClientsModule(ctx),
  };
}
