import {
  TAILSCALE_API_BASE,
  type TailscaleAccessToken,
  TailscaleHttpError,
} from "./types";

// Refresh slightly before expiry to avoid using a token that the server has
// already considered expired by the time the request lands.
const REFRESH_LEEWAY_SEC = 60;

export type AccessTokenProvider = {
  get(): Promise<string>;
};

export function createAccessTokenProvider(opts: {
  clientId: string;
  clientSecret: string;
}): AccessTokenProvider {
  let cached: { token: string; expiresAt: number } | null = null;
  // Single-flight: concurrent get() callers crossing the expiry boundary
  // would otherwise each fire a fetchNew() and waste OAuth tokens.
  let pending: Promise<{ token: string; expiresAt: number }> | null = null;

  async function fetchNew(): Promise<{ token: string; expiresAt: number }> {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
    });
    const res = await fetch(`${TAILSCALE_API_BASE}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new TailscaleHttpError(res.status, "POST", "/oauth/token", text);
    }
    const parsed = JSON.parse(text) as TailscaleAccessToken;
    return {
      token: parsed.access_token,
      expiresAt:
        Math.floor(Date.now() / 1000) + parsed.expires_in - REFRESH_LEEWAY_SEC,
    };
  }

  return {
    async get(): Promise<string> {
      const now = Math.floor(Date.now() / 1000);
      if (cached && cached.expiresAt > now) return cached.token;
      if (!pending) {
        pending = fetchNew().finally(() => {
          pending = null;
        });
      }
      cached = await pending;
      return cached.token;
    },
  };
}
