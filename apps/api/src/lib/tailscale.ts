import { config } from "@aliturki/stackberth-common/config";
import { clients } from "@aliturki/stackberth-core";
import { InternalError } from "./errors";

type TailscaleClient = ReturnType<
  typeof clients.tailscale.createTailscaleClient
>;

let cachedBootstrapClient: TailscaleClient | null = null;

// Caching the instance is safe: the SDK keeps no per-request state beyond an
// internal access-token cache.
export function getBootstrapTailscaleClient(): TailscaleClient {
  if (cachedBootstrapClient) return cachedBootstrapClient;
  const clientId = config.TAILSCALE_OAUTH_CLIENT_ID;
  const clientSecret = config.TAILSCALE_OAUTH_CLIENT_SECRET;
  const tailnet = config.TAILSCALE_TAILNET;
  if (!clientId || !clientSecret || !tailnet) {
    throw new InternalError(
      "Tailscale platform credentials not configured",
      "tailscale.unconfigured",
    );
  }
  cachedBootstrapClient = clients.tailscale.createTailscaleClient({
    clientId,
    clientSecret,
    tailnet,
  });
  return cachedBootstrapClient;
}

// The bootstrap OAuth client acts under its own tag. Tailscale requires the
// actor's tag to be listed as an owner of any tag it stamps onto new keys.
// Reads the client's tag from /keys?all=true at first use and caches.
let cachedBootstrapTag: string | null = null;
export async function getBootstrapClientTag(): Promise<string> {
  if (cachedBootstrapTag) return cachedBootstrapTag;
  const ts = getBootstrapTailscaleClient();
  const id = config.TAILSCALE_OAUTH_CLIENT_ID;
  if (!id) {
    throw new InternalError(
      "TAILSCALE_OAUTH_CLIENT_ID missing",
      "tailscale.unconfigured",
    );
  }
  const oauthClients = await ts.oauthClients.list();
  const self = oauthClients.find((c) => c.id === id);
  const firstTag = self?.tags[0];
  if (!firstTag) {
    throw new InternalError(
      `bootstrap OAuth client ${id} has no tag in Tailscale; cannot patch tag ownership`,
      "tailscale.bootstrap_client_untagged",
    );
  }
  cachedBootstrapTag = firstTag;
  return cachedBootstrapTag;
}

// Per-cluster client: uses the OAuth credentials issued at host-cluster
// create-time. Reuses the platform tailnet (same tailnet as the platform
// bootstrap client - per-tenant tailnets are out of scope).
export function getPerClusterTailscaleClient(opts: {
  clientId: string;
  clientSecret: string;
}): TailscaleClient {
  const tailnet = config.TAILSCALE_TAILNET;
  if (!tailnet) {
    throw new InternalError(
      "TAILSCALE_TAILNET not set; cannot issue per-cluster auth keys",
      "tailscale.tailnet_missing",
    );
  }
  return clients.tailscale.createTailscaleClient({
    clientId: opts.clientId,
    clientSecret: opts.clientSecret,
    tailnet,
  });
}

// auth-keys are single-use (reusable=false), so once consumed by `tailscale
// up` they linger in the admin until their TTL elapses. Sweep before issuing
// a new key: delete anything invalid (consumed/expired) OR unused-and-older-
// than-this window (the script crashed before tailscale_up, never consumed).
// 5 min is generous: install.sh consumes within ~10s on a healthy run.
const AUTH_KEY_SWEEP_AGE_MS = 5 * 60 * 1000;

// Best-effort GC. Failure to sweep does NOT block credential issuance;
// orphans cap out at the key's own 30-min expirySeconds either way.
export async function sweepStaleAuthKeys(
  client: TailscaleClient,
  tag: string,
): Promise<void> {
  let keys: Awaited<ReturnType<TailscaleClient["authKeys"]["list"]>>;
  try {
    keys = await client.authKeys.list({ tag });
  } catch (err) {
    console.warn("[tailscale-sweep] list failed; skipping GC this round", {
      tag,
      errName: err instanceof Error ? err.name : "unknown",
    });
    return;
  }
  const cutoff = Date.now() - AUTH_KEY_SWEEP_AGE_MS;
  const stale = keys.filter((k) => {
    if (k.invalid) return true;
    const createdMs = k.created ? new Date(k.created).getTime() : 0;
    return Number.isFinite(createdMs) && createdMs < cutoff;
  });
  for (const k of stale) {
    try {
      await client.authKeys.delete(k.id);
    } catch (err) {
      console.warn("[tailscale-sweep] delete failed", {
        tag,
        keyId: k.id,
        errName: err instanceof Error ? err.name : "unknown",
      });
    }
  }
}
