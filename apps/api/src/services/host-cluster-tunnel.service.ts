import { config } from "@aliturki/stackberth-common/config";
import { CLUSTER_REACH_MODE } from "@aliturki/stackberth-common/constants";
import { cloudflare, k8s } from "@aliturki/stackberth-core/clients";
import {
  type HostClusterRow,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import { decryptPayload, encryptPayload } from "@aliturki/stackberth-db/crypto";
import { ConflictError, errorMessage } from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";
import { buildTunnelIngressConfig } from "../lib/tunnel-ingress";

const LOG_PREFIX = "[host-cluster-tunnel]";

const TUNNEL_RESULT_STATUSES = ["provisioned", "skipped", "disabled"] as const;
export type TunnelResultStatus = (typeof TUNNEL_RESULT_STATUSES)[number];

const TUNNEL_ORIGINS = ["created", "adopted"] as const;
export type TunnelOrigin = (typeof TUNNEL_ORIGINS)[number];
export const TUNNEL_ORIGIN = Object.fromEntries(
  TUNNEL_ORIGINS.map((o) => [o, o]),
) as { readonly [O in TunnelOrigin]: O };

export type TunnelSyncResult = {
  status: TunnelResultStatus;
  tunnelId?: string;
  // Set only on the run that bound the tunnel to the row, so an operator can
  // tell a fresh tunnel from one that was already in the account.
  tunnelOrigin?: TunnelOrigin;
};

// The edge half also hands back the connector token so a caller that runs
// before the cluster exists (bootstrap, for apiserverReachMode=cf-tunnel-access)
// can pass it to install.sh.
export type TunnelEdgeResult = TunnelSyncResult & { token?: string };

type TunnelEnv = { apiToken: string; accountId: string };

// Prefer the dedicated tunnel pair: the tunnel must live in the account that
// owns the tenant-app zone (cfargotunnel CNAMEs are same-account-only), which
// is not necessarily the R2/provisioning account behind CF_ACCOUNT_*.
function readEnv(): TunnelEnv | null {
  const apiToken = config.CF_TUNNEL_API_TOKEN ?? config.CF_ACCOUNT_API_TOKEN;
  const accountId = config.CF_TUNNEL_ACCOUNT_ID ?? config.CF_ACCOUNT_ID;
  if (!apiToken || !accountId) return null;
  return { apiToken, accountId };
}

// Whether the platform can provision Cloudflare Tunnels at all. When false, a
// reachMode=tunnel host stays unprovisioned no matter how often remediate runs
// (ensureHostClusterTunnel returns "disabled"), so the doctor surfaces this as
// a distinct, non-remediable gap rather than a "run remediate" nudge.
export function tunnelPlatformConfigured(): boolean {
  return readEnv() !== null;
}

type TunnelCluster = { id: string; slug: string };

// Keyed on the cluster id, not the slug: slugs are unique per-tenant only
// (host_cluster_tenant_slug_uidx) while CF_TUNNEL_ACCOUNT_ID is one
// platform-wide account, so a slug-only name lets two tenants derive the same
// tunnel and adopt each other's connector. The slug rides along for operator
// legibility in the Cloudflare dashboard.
function tunnelName(cluster: TunnelCluster): string {
  return `stackberth-host-${cluster.slug}-${cluster.id}`;
}

// The owner lookup is a parameter so the adoption decision - the half that has
// to refuse another cluster's tunnel - is exercisable without a database.
export type TunnelOwnerLookup = (
  tunnelId: string,
) => Promise<{ id: string } | null>;

// Create the cluster's tunnel, or adopt the one already sitting under that name
// (a tunnel outlives the row that created it: DB reset, row recreated). Listing
// first keeps the decision off Cloudflare's failure shape; the duplicate-name
// retry only covers the race where a concurrent reconcile created it in between.
export async function resolveHostClusterTunnel(
  client: cloudflare.CloudflareClient,
  accountId: string,
  cluster: TunnelCluster,
  lookupOwner: TunnelOwnerLookup = hostClustersRepository.getByCfTunnelId,
): Promise<{ tunnel: cloudflare.CfdTunnel; origin: TunnelOrigin }> {
  const name = tunnelName(cluster);

  const existing = await findAdoptableTunnel(
    client,
    accountId,
    name,
    cluster,
    lookupOwner,
  );
  if (existing) return { tunnel: existing, origin: TUNNEL_ORIGIN.adopted };

  try {
    const created = await cloudflare.createCfdTunnel(client, accountId, name);
    return { tunnel: created, origin: TUNNEL_ORIGIN.created };
  } catch (err) {
    if (!cloudflare.isDuplicateCfdTunnelNameError(err)) throw err;
    const raced = await findAdoptableTunnel(
      client,
      accountId,
      name,
      cluster,
      lookupOwner,
    );
    if (!raced) throw err;
    return { tunnel: raced, origin: TUNNEL_ORIGIN.adopted };
  }
}

async function findAdoptableTunnel(
  client: cloudflare.CloudflareClient,
  accountId: string,
  name: string,
  cluster: TunnelCluster,
  lookupOwner: TunnelOwnerLookup,
): Promise<cloudflare.CfdTunnel | null> {
  const candidates = await cloudflare.listCfdTunnelsByName(
    client,
    accountId,
    name,
  );
  const match = candidates.find((t) => t.name === name);
  if (!match) return null;

  // PUT .../configurations applies to remotely-managed tunnels only, so a
  // locally-managed one would take the ingress silently and 502 every app.
  if (match.config_src !== cloudflare.CFD_TUNNEL_CONFIG_SRC.cloudflare) {
    throw new ConflictError(
      `tunnel ${match.id} is locally managed and cannot take a remote ingress config`,
      "host_cluster.tunnel_not_remotely_managed",
    );
  }

  const owner = await lookupOwner(match.id);
  if (owner && owner.id !== cluster.id) {
    throw new ConflictError(
      `tunnel ${match.id} is already bound to host cluster ${owner.id}`,
      "host_cluster.tunnel_bound_elsewhere",
    );
  }
  return match;
}

// Provision (or reconcile) the Cloudflare Tunnel + in-cluster cloudflared
// connector for a reachMode=tunnel host cluster. Idempotent: reuses an existing
// cfTunnelId (or adopts the tunnel by name when the row lost it), re-pushes the
// ingress config, re-applies the connector. Best-effort caller contract -
// throws only on a hard CF/k8s failure the caller logs.
export async function ensureHostClusterTunnel(
  row: HostClusterRow,
): Promise<TunnelSyncResult> {
  const edge = await ensureHostClusterTunnelEdge(row);
  if (edge.status !== "provisioned" || !edge.token) return edge;

  const k8sClient = await getHostClusterRegistry().get(row.id);
  await k8s.ensureCloudflared(k8sClient, { tunnelToken: edge.token });

  return {
    status: edge.status,
    tunnelId: edge.tunnelId,
    tunnelOrigin: edge.tunnelOrigin,
  };
}

// The Cloudflare half only: create/reuse the tunnel and push its ingress
// config. Split out of ensureHostClusterTunnel because a cf-tunnel-access
// cluster needs the tunnel to exist BEFORE the box runs install.sh - the
// console cannot reach the apiserver to apply the connector itself until the
// connector is already dialing out, so install.sh applies it from this token.
export async function ensureHostClusterTunnelEdge(
  row: HostClusterRow,
): Promise<TunnelEdgeResult> {
  const mode = row.reachMode;
  if (mode !== CLUSTER_REACH_MODE.tunnel) return { status: "skipped" };

  const env = readEnv();
  if (!env) {
    console.info(
      `${LOG_PREFIX} disabled (no CF_TUNNEL_* pair and no CF_ACCOUNT_* fallback)`,
    );
    return { status: "disabled" };
  }

  const client = cloudflare.createCloudflareClient(env.apiToken);

  let tunnelId = row.cfTunnelId;
  let tunnelOrigin: TunnelOrigin | undefined;
  let token: string;
  if (tunnelId) {
    token = await resolveToken(client, env.accountId, tunnelId, row);
  } else {
    const resolved = await resolveHostClusterTunnel(client, env.accountId, row);
    tunnelId = resolved.tunnel.id;
    tunnelOrigin = resolved.origin;
    console.info(`${LOG_PREFIX} tunnel ${resolved.origin}`, {
      hostClusterId: row.id,
      tunnelId,
      tunnelName: resolved.tunnel.name,
    });
    token = await cloudflare.getCfdTunnelToken(client, env.accountId, tunnelId);
    await hostClustersRepository.update({
      id: row.id,
      cfTunnelId: tunnelId,
      cfTunnelTokenEncryptedB64: await encryptPayload(token),
    });
  }

  await cloudflare.putCfdTunnelConfiguration(
    client,
    env.accountId,
    tunnelId,
    buildTunnelIngressConfig(row),
  );

  return { status: "provisioned", tunnelId, tunnelOrigin, token };
}

// Prefer the stored encrypted token (no CF round-trip); re-fetch from CF if the
// row predates the column or the ciphertext is unreadable. The token is stable
// for a tunnel's lifetime, so a re-fetch is safe.
async function resolveToken(
  client: cloudflare.CloudflareClient,
  accountId: string,
  tunnelId: string,
  row: HostClusterRow,
): Promise<string> {
  if (row.cfTunnelTokenEncryptedB64) {
    try {
      return await decryptPayload(row.cfTunnelTokenEncryptedB64);
    } catch (err) {
      console.warn(`${LOG_PREFIX} stored token unreadable; re-fetching`, {
        hostClusterId: row.id,
        err: errorMessage(err),
      });
    }
  }
  const token = await cloudflare.getCfdTunnelToken(client, accountId, tunnelId);
  await hostClustersRepository.update({
    id: row.id,
    cfTunnelTokenEncryptedB64: await encryptPayload(token),
  });
  return token;
}

// Cascade-clean on cluster teardown / reach-mode change: delete the CF tunnel
// and remove the in-cluster connector. Best-effort; a CF outage never blocks
// the DB delete. The wildcard CNAME is dropped separately by
// removeHostClusterAppDns.
export async function removeHostClusterTunnel(
  row: HostClusterRow,
): Promise<{ skipped: boolean; failures: string[] }> {
  const env = readEnv();
  if (!env || !row.cfTunnelId) return { skipped: true, failures: [] };
  const failures: string[] = [];
  try {
    await cloudflare.deleteCfdTunnel(
      cloudflare.createCloudflareClient(env.apiToken),
      env.accountId,
      row.cfTunnelId,
    );
  } catch (err) {
    failures.push("tunnel delete");
    console.warn(`${LOG_PREFIX} tunnel delete failed`, {
      hostClusterId: row.id,
      err: errorMessage(err),
    });
  }
  try {
    const k8sClient = await getHostClusterRegistry().get(row.id);
    await k8s.removeCloudflared(k8sClient);
  } catch (err) {
    failures.push("connector removal");
    console.warn(`${LOG_PREFIX} connector removal failed`, {
      hostClusterId: row.id,
      err: errorMessage(err),
    });
  }
  return { skipped: false, failures };
}
