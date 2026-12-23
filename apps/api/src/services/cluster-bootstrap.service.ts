import { config } from "@aliturki/stackberth-common/config";
import {
  APISERVER_REACH_MODE,
  DURABLE_JOB_KIND,
  HOST_CLUSTER_BOOTSTRAP_STATE,
} from "@aliturki/stackberth-common/constants";
import {
  BOOTSTRAP_EVENT_STATUS,
  type BootstrapCredentialsResponse,
  type BootstrapEventStatus,
  type BootstrapStage,
  CLUSTER_NODE_ROLE,
  type HandbackResponse,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  clusterBootstrapEventsRepository,
  clusterBootstrapTokensRepository,
  decryptPayload,
  encryptPayload,
  type HostClusterRow,
  hostClustersRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";
import { apiserverTunnelHost } from "../lib/apiserver-host";
import {
  BadRequestError,
  ConflictError,
  errorMessage,
  InternalError,
  NotFoundError,
  UnauthorizedError,
} from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";
import {
  getPerClusterTailscaleClient,
  sweepStaleAuthKeys,
} from "../lib/tailscale";
import { attachHostClusterToNodeInformer } from "./cluster-node-status-informer.service";
import { attachHostClusterToDeployStatusInformer } from "./deploy-status-informer.service";
import { getDurableDispatcher, mirrorBootstrapEvent } from "./durable";
import { hostClusterAddonService } from "./host-cluster-addon.service";
import { ensureApiserverAccess } from "./host-cluster-apiserver-access.service";
import { syncHostClusterAppDns } from "./host-cluster-app-dns.service";
import { ensureHostClusterTunnel } from "./host-cluster-tunnel.service";
import { attachHostClusterToManagedServiceInformer } from "./managed-service-status-informer.service";
import { attachHostClusterToTemplateInstanceInformer } from "./template-instance-status-informer.service";

// One-shot node-join key; node consumes it on first `tailscale up`.
const AUTH_KEY_TTL_SECONDS = 30 * 60;

const MAX_KUBECONFIG_BYTES = 256 * 1024;

const HANDBACK_MODES = ["first-time", "refresh"] as const;
type HandbackMode = (typeof HANDBACK_MODES)[number];

function resolveHandbackMode(state: string): HandbackMode {
  if (state === HOST_CLUSTER_BOOTSTRAP_STATE.ready) return "first-time";
  if (state === HOST_CLUSTER_BOOTSTRAP_STATE.active) return "refresh";
  throw new BadRequestError(
    `handback requires bootstrapState='ready' or 'active', got '${state}'`,
    "device_auth.handback_invalid_state",
  );
}

// Exported for smoke tests; not part of the public service surface.
export function assertValidHandbackKubeconfig(opts: {
  yaml: string;
  expectedFqdn: string;
}): void {
  if (Buffer.byteLength(opts.yaml, "utf8") > MAX_KUBECONFIG_BYTES) {
    throw new BadRequestError(
      `kubeconfig exceeds ${MAX_KUBECONFIG_BYTES} bytes`,
      "device_auth.handback_kubeconfig_too_large",
    );
  }
  let kc: ReturnType<typeof k8s.loadKubeconfigFromYaml>;
  try {
    kc = k8s.loadKubeconfigFromYaml(opts.yaml);
  } catch (err) {
    throw new BadRequestError(
      `kubeconfig parse failed: ${errorMessage(err)}`,
      "device_auth.handback_kubeconfig_invalid",
    );
  }
  // Exact shape install.sh emits: 1 cluster, 1 user, https://<expected fqdn>.
  // Looser checks would allow cross-tenant apiserver redirection.
  if (kc.clusters.length !== 1) {
    throw new BadRequestError(
      `kubeconfig must contain exactly 1 cluster; got ${kc.clusters.length}`,
      "device_auth.handback_kubeconfig_invalid",
    );
  }
  if (kc.users.length !== 1) {
    throw new BadRequestError(
      `kubeconfig must contain exactly 1 user; got ${kc.users.length}`,
      "device_auth.handback_kubeconfig_invalid",
    );
  }
  if (!kc.getCurrentContext()) {
    throw new BadRequestError(
      "kubeconfig has no current-context",
      "device_auth.handback_kubeconfig_invalid",
    );
  }
  const cluster = kc.getCurrentCluster();
  if (!cluster) {
    throw new BadRequestError(
      "kubeconfig current-context resolves to no cluster",
      "device_auth.handback_kubeconfig_invalid",
    );
  }
  let url: URL;
  try {
    url = new URL(cluster.server);
  } catch {
    throw new BadRequestError(
      "kubeconfig server URL is malformed",
      "device_auth.handback_kubeconfig_invalid",
    );
  }
  if (url.protocol !== "https:") {
    throw new BadRequestError(
      `kubeconfig server URL must use https; got ${url.protocol}`,
      "device_auth.handback_kubeconfig_invalid",
    );
  }
  if (url.hostname !== opts.expectedFqdn) {
    throw new BadRequestError(
      `kubeconfig server hostname does not match this host_cluster's tailnet FQDN`,
      "device_auth.handback_kubeconfig_hostname_mismatch",
    );
  }
}

// 8 chars of cuid2 suffix dodges Tailscale's hostname-collision -N
// auto-suffix and the MagicDNS-corpse trap (offline devices keep resolving
// for hours). 63 is the DNS label limit (RFC 1035 §2.3.4) since the FQDN
// is <hostname>.<tailnet>.ts.net and each label must fit.
const TAILSCALE_HOSTNAME_ID_LEN = 8;
const DNS_LABEL_MAX_LEN = 63;

export function clusterTailscaleHostname(cluster: {
  slug: string;
  id: string;
}): string {
  const idPart = cluster.id.slice(0, TAILSCALE_HOSTNAME_ID_LEN);
  const maxSlugLen = DNS_LABEL_MAX_LEN - 1 - idPart.length;
  const slug = cluster.slug.slice(0, maxSlugLen).replace(/-+$/, "");
  return `${slug}-${idPart}`;
}

export function expectedTailnetFqdn(cluster: {
  slug: string;
  id: string;
}): string {
  return `${clusterTailscaleHostname(cluster)}.${requireTailnetSuffix()}`;
}

function requireTailnetSuffix(): string {
  const suffix = config.TAILSCALE_MAGIC_DNS_SUFFIX;
  if (!suffix) {
    console.error(
      "[cluster-bootstrap] TAILSCALE_MAGIC_DNS_SUFFIX unset; cannot derive tailnet hostnames",
    );
    throw new InternalError(
      "tailnet DNS suffix not configured. Contact the platform admin.",
      "device_auth.handback_tailnet_suffix_unconfigured",
    );
  }
  return suffix;
}

// Opaque length for the operator hostname: longer than the node id slice
// because this name is PUBLIC (below), so lean harder on the cuid2 entropy.
const OPERATOR_HOSTNAME_ID_LEN = 12;

// Hostname for this cluster's Tailscale operator device (operatorConfig.hostname
// in install.sh). Distinct from the node hostname so the operator's API server
// proxy gets its own stable MagicDNS name. The console is the single source of
// this string: it derives it here, hands it to install.sh, and reaches the
// proxy at the matching FQDN.
//
// PUBLIC: the proxy uses tailnet HTTPS (Let's Encrypt), so this name is
// published to public Certificate Transparency logs, permanently. It must NOT
// encode tenant-identifying info (no slug) - only the brand + an opaque row id.
export function clusterOperatorHostname(cluster: { id: string }): string {
  return `stackberth-op-${cluster.id.slice(0, OPERATOR_HOSTNAME_ID_LEN)}`;
}

export function clusterOperatorProxyFqdn(cluster: { id: string }): string {
  return `${clusterOperatorHostname(cluster)}.${requireTailnetSuffix()}`;
}

// Which kubeconfig the console stores for steady-state reach. The node always
// hands back a bearer kubeconfig at its own tailnet FQDN; we validate that to
// confirm it came up, but we never reach through it.
//
// tailscale-proxy stores a TOKENLESS config at the operator's MagicDNS FQDN -
// the proxy authenticates by the console's tailnet identity and injects
// impersonation, so a token there would be ignored.
// cf-tunnel-access stores the handed-back ServiceAccount token pointed at the
// cluster's Cloudflare hostname: the edge authenticates the console, Kubernetes
// still needs to know which ServiceAccount is calling.
function buildStoredKubeconfig(
  cluster: HostClusterRow,
  handedBackYaml: string,
): string {
  if (cluster.apiserverReachMode !== APISERVER_REACH_MODE["cf-tunnel-access"]) {
    return k8s.buildApiServerProxyKubeconfig({
      clusterName: cluster.slug,
      proxyFqdn: clusterOperatorProxyFqdn(cluster),
    });
  }
  const bearerToken = k8s
    .loadKubeconfigFromYaml(handedBackYaml)
    .getCurrentUser()?.token;
  if (!bearerToken) {
    throw new BadRequestError(
      "handback kubeconfig carries no ServiceAccount token",
      "cluster_bootstrap.handback_token_missing",
    );
  }
  return k8s.buildTunnelAccessKubeconfig({
    clusterName: cluster.slug,
    hostname: apiserverTunnelHost(cluster),
    bearerToken,
  });
}

// Resolve the bootstrap token by deviceCode and assert the bearer is the admin
// who approved it. Shared by the bearer-authed progress + handback paths.
// (fetchCredentials needs the single-use `getActiveByDeviceCode` variant, so it
// authorizes inline.)
async function authorizeBootstrapToken(deviceCode: string, userId: string) {
  const token =
    await clusterBootstrapTokensRepository.getByDeviceCode(deviceCode);
  if (!token) throw new NotFoundError("ClusterBootstrapToken");
  if (token.approvedByUserId !== userId) {
    throw new UnauthorizedError("device_auth.bearer_user_mismatch");
  }
  return token;
}

export const clusterBootstrapService = {
  // Append an install-progress event; resolves the host cluster from the
  // bearer's deviceCode binding. Bearer auth (same as /credentials and
  // /handback) is verified at the route layer.
  async reportProgress(input: {
    deviceCode: string;
    userId: string;
    stage: BootstrapStage;
    status: BootstrapEventStatus;
    message?: string | null;
    durationMs?: number | null;
  }): Promise<void> {
    const token = await authorizeBootstrapToken(input.deviceCode, input.userId);
    await clusterBootstrapEventsRepository.create({
      hostClusterId: token.hostClusterId,
      deviceCode: input.deviceCode,
      stage: input.stage,
      status: input.status,
      message: input.message ?? null,
      durationMs: input.durationMs ?? null,
    });
    // An error event means install.sh aborted; flip the cluster to 'failed' so
    // the admin UI surfaces it (and re-bootstrap is required) instead of leaving
    // it looking healthy. install.sh's EXIT trap guarantees one fires on any
    // non-zero exit, including a `die`. setFailed refuses to demote an already-
    // active cluster, so a late trap firing after a successful handback is a
    // no-op here.
    if (input.status === BOOTSTRAP_EVENT_STATUS.error) {
      await hostClustersRepository.setFailed({
        id: token.hostClusterId,
        error: input.message ?? `bootstrap stage '${input.stage}' failed`,
      });
    }
    // preflight/start is stage[0] of every install.sh/join.sh run - server or
    // agent, fresh install or re-run - so it is the one deterministic point to
    // start this attempt's durable watch. No-ops to inline when no engine is
    // configured (see durable/inline.ts).
    if (input.stage === "preflight" && input.status === "start") {
      await getDurableDispatcher().dispatch({
        kind: DURABLE_JOB_KIND["cluster-bootstrap-watch"],
        payload: {
          hostClusterId: token.hostClusterId,
          attemptId: token.id,
        },
      });
    }
    await mirrorBootstrapEvent({
      hostClusterId: token.hostClusterId,
      stage: input.stage,
      status: input.status,
      message: input.message,
    });
  },

  async fetchCredentials(input: {
    deviceCode: string;
    userId: string;
  }): Promise<BootstrapCredentialsResponse> {
    const pending =
      await clusterBootstrapTokensRepository.getActiveByDeviceCode(
        input.deviceCode,
      );
    if (!pending) {
      throw new NotFoundError("ClusterBootstrapToken");
    }
    if (pending.approvedByUserId !== input.userId) {
      throw new UnauthorizedError("device_auth.bearer_user_mismatch");
    }

    const cluster = await hostClustersRepository.getById(pending.hostClusterId);
    if (!cluster) throw new NotFoundError("HostCluster");
    if (cluster.deletedAt) {
      throw new BadRequestError(
        "host cluster has been deleted",
        "device_auth.cluster_deleted",
      );
    }
    if (cluster.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.failed) {
      throw new BadRequestError(
        "host cluster bootstrap is in 'failed' state; retry bootstrap before /issue",
        "device_auth.cluster_bootstrap_failed",
      );
    }
    const tunnelReach =
      cluster.apiserverReachMode === APISERVER_REACH_MODE["cf-tunnel-access"];
    if (
      !cluster.tailscaleOauthClientId ||
      !cluster.tailscaleOauthClientSecretEncryptedB64
    ) {
      throw new BadRequestError(
        "host cluster missing tailscale bootstrap credentials",
        "device_auth.cluster_missing_credentials",
      );
    }
    // Each reach mode needs a different second credential: tailscale-proxy the
    // operator OAuth client (it runs the API-server proxy), cf-tunnel-access
    // the connector token (install.sh brings up cloudflared with it).
    if (
      !tunnelReach &&
      (!cluster.tailscaleOperatorOauthClientId ||
        !cluster.tailscaleOperatorOauthClientSecretEncryptedB64)
    ) {
      throw new BadRequestError(
        "host cluster missing tailscale operator credentials",
        "device_auth.cluster_missing_credentials",
      );
    }
    if (tunnelReach && !cluster.cfTunnelTokenEncryptedB64) {
      throw new BadRequestError(
        "host cluster is set to tunnel apiserver reach but has no tunnel connector token; re-run bootstrap",
        "device_auth.cluster_missing_tunnel_token",
      );
    }

    const tenant = await tenantsRepository.getById(cluster.tenantId);
    if (!tenant) throw new InternalError("tenant row missing for host cluster");

    // Decrypt + issue the auth-key BEFORE marking the token consumed, so a
    // transient Tailscale 5xx (or decrypt failure) doesn't permanently burn
    // the token and force the operator to re-approve from scratch. Mirrors
    // the handback path's validate-before-consume ordering.
    let tailscaleClientSecret: string;
    let operatorClientSecret: string | null;
    let cloudflaredToken: string | null;
    let kubeconfigYaml: string | null;
    try {
      tailscaleClientSecret = await decryptPayload(
        cluster.tailscaleOauthClientSecretEncryptedB64,
      );
      operatorClientSecret =
        cluster.tailscaleOperatorOauthClientSecretEncryptedB64
          ? await decryptPayload(
              cluster.tailscaleOperatorOauthClientSecretEncryptedB64,
            )
          : null;
      cloudflaredToken = cluster.cfTunnelTokenEncryptedB64
        ? await decryptPayload(cluster.cfTunnelTokenEncryptedB64)
        : null;
      kubeconfigYaml = cluster.kubeconfigEncryptedB64
        ? await decryptPayload(cluster.kubeconfigEncryptedB64)
        : null;
    } catch (err) {
      // Do not log err.message: AES-GCM decrypt errors can embed
      // tag/ciphertext fragments. Log err.name + correlation only.
      console.error("[cluster-bootstrap] decrypt failed for host cluster", {
        hostClusterId: cluster.id,
        hostClusterSlug: cluster.slug,
        errName: err instanceof Error ? err.name : "unknown",
      });
      throw err;
    }

    // Issue the node-join auth-key server-side via the per-cluster OAuth
    // client; the box never sees the OAuth client itself. Tags must match
    // what the OAuth client was created with (host-cluster.service:
    // tags=[row.tailscaleTag]).
    const ts = getPerClusterTailscaleClient({
      clientId: cluster.tailscaleOauthClientId,
      clientSecret: tailscaleClientSecret,
    });
    await sweepStaleAuthKeys(ts, cluster.tailscaleTag);
    const issued = await ts.authKeys.create({
      description: `node ${cluster.slug}`.slice(0, 50),
      tags: [cluster.tailscaleTag],
      reusable: false,
      ephemeral: false,
      preauthorized: true,
      expirySeconds: AUTH_KEY_TTL_SECONDS,
    });

    // Only consume the token after the auth-key is in hand. A concurrent
    // duplicate /credentials call could pass the getActive gate and issue
    // a second auth-key; the loser is rejected here. The orphaned key is
    // tag-restricted + 30min TTL so blast radius is bounded.
    const consumed = await clusterBootstrapTokensRepository.markConsumed(
      input.deviceCode,
    );
    if (!consumed) {
      throw new UnauthorizedError("device_auth.token_already_consumed");
    }

    return {
      hostClusterId: cluster.id,
      hostClusterSlug: cluster.slug,
      tenantSlug: tenant.slug,
      tailscaleTag: cluster.tailscaleTag,
      tailscaleHostname: clusterTailscaleHostname(cluster),
      tailscaleAuthKey: issued.key,
      kubeconfigYaml,
      // install.sh branches on this: tailscale-proxy installs the operator
      // from the operator* fields, cf-tunnel-access brings up cloudflared from
      // cloudflaredTunnelToken and skips the operator entirely.
      apiserverReachMode: cluster.apiserverReachMode,
      operatorHostname: clusterOperatorHostname(cluster),
      operatorOauthClientId: cluster.tailscaleOperatorOauthClientId,
      operatorOauthClientSecret: operatorClientSecret,
      cloudflaredTunnelToken: cloudflaredToken,
    };
  },

  async handback(input: {
    deviceCode: string;
    userId: string;
    kubeconfigYaml: string;
    k3sJoinToken: string;
  }): Promise<HandbackResponse> {
    const token = await authorizeBootstrapToken(input.deviceCode, input.userId);
    if (token.requestedRole !== CLUSTER_NODE_ROLE.server) {
      throw new BadRequestError(
        `bootstrap token role is '${token.requestedRole}', not 'server'; agent tokens cannot call /handback`,
        "device_auth.token_role_mismatch",
      );
    }
    // Credentials must have been fetched first; otherwise an attacker holding
    // a never-fetched token could skip /credentials and inject a kubeconfig.
    if (token.consumedAt === null) {
      throw new UnauthorizedError(
        "device_auth.handback_requires_credentials_first",
      );
    }

    // Lookup + validate + encrypt BEFORE marking handback consumed, so a
    // recoverable error (deleted cluster, bad yaml, encrypt failure) does
    // not permanently burn the token.
    const cluster = await hostClustersRepository.getById(token.hostClusterId);
    if (!cluster) throw new NotFoundError("HostCluster");

    // ready -> first-time attach; active -> repair re-run (overwrite
    // kubeconfig + token, no state change). Refresh is intentional: an
    // operator re-run of install.sh on the box is the canonical repair
    // primitive for cert rotation, EC2 stop/start drift, kubeconfig staleness.
    const mode = resolveHandbackMode(cluster.bootstrapState);

    const expectedFqdn = expectedTailnetFqdn(cluster);
    assertValidHandbackKubeconfig({
      yaml: input.kubeconfigYaml,
      expectedFqdn,
    });

    let tokenConsumed = false;
    let updated: Awaited<
      ReturnType<typeof hostClustersRepository.attachKubeconfig>
    > = null;
    try {
      // The node hands back a bearer kubeconfig at its own tailnet FQDN; we
      // validate it (above) to confirm the node came up, but we don't reach
      // via it. Steady-state reach is the operator's API server proxy: store a
      // tokenless kubeconfig pointing at the operator's MagicDNS FQDN, where
      // auth is by the console's tailnet identity. install.sh stands the
      // operator up before handback.
      const encryptedKubeconfig = await encryptPayload(
        buildStoredKubeconfig(cluster, input.kubeconfigYaml),
      );
      const encryptedK3sJoinToken = await encryptPayload(input.k3sJoinToken);
      const consumedRow =
        await clusterBootstrapTokensRepository.markHandbackConsumed(
          input.deviceCode,
        );
      if (!consumedRow) {
        throw new UnauthorizedError("device_auth.handback_already_consumed");
      }
      tokenConsumed = true;
      const fromState =
        mode === "first-time"
          ? HOST_CLUSTER_BOOTSTRAP_STATE.ready
          : HOST_CLUSTER_BOOTSTRAP_STATE.active;
      updated = await hostClustersRepository.attachKubeconfig({
        id: cluster.id,
        encryptedKubeconfig,
        encryptedK3sJoinToken,
        transitionToActive: true,
        fromState,
      });
      if (!updated) {
        throw new ConflictError(
          `host cluster state changed during handback (mode=${mode})`,
          "device_auth.handback_state_changed",
        );
      }
    } catch (err) {
      if (tokenConsumed && err instanceof ConflictError) {
        console.error(
          "[cluster-bootstrap] handback lost optimistic state guard; token burned",
          { hostClusterId: cluster.id, hostClusterSlug: cluster.slug, mode },
        );
      }
      throw err;
    }
    getHostClusterRegistry().invalidate(cluster.id);
    // Wire the new (or refreshed) cluster into the node-status informer so
    // the UI reflects agent Ready transitions without an api restart.
    void attachHostClusterToNodeInformer(updated);
    // Same for the managed-service watches (CNPG + Valkey), so a Postgres/Valkey
    // provisioned on this cluster promotes SYNCING -> HEALTHY without a restart.
    void attachHostClusterToManagedServiceInformer(updated);
    // Same for the app deploy + template-instance watches, so the FIRST deploy
    // on a freshly-bootstrapped cluster promotes SYNCING/APPLYING -> HEALTHY
    // without a restart (otherwise the boot-time enumeration missed this cluster
    // and every deploy would look stuck "deploying").
    void attachHostClusterToDeployStatusInformer(updated);
    void attachHostClusterToTemplateInstanceInformer(updated);
    // Built-in core components (cert-manager, ...) self-install once the
    // cluster is active. Best-effort + idempotent: a failure must not fail
    // handback - it surfaces as a failed addon row, retryable via install-core.
    if (updated.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.active) {
      void hostClusterAddonService
        .installRequired(updated.id)
        .catch((err: unknown) =>
          console.error(
            "[cluster-bootstrap] core addon auto-install failed",
            { hostClusterId: updated.id },
            err,
          ),
        );
      // Provision the Cloudflare Tunnel + in-cluster connector for
      // reachMode=tunnel clusters (no-op for public-ip), THEN point the
      // tenant's wildcard app-DNS at the cluster (node IPs for public-ip, the
      // tunnel CNAME for tunnel mode). The DNS sync re-reads the row so it sees
      // the cfTunnelId the tunnel step just wrote. Best-effort; a CF failure
      // must not fail handback - it re-runs on the next handback/refresh.
      void ensureHostClusterTunnel(updated)
        .catch((err: unknown) => {
          console.error(
            "[cluster-bootstrap] tunnel provisioning failed",
            { hostClusterId: updated.id },
            err,
          );
          return null;
        })
        .then(() => hostClustersRepository.getById(updated.id))
        .then(async (row) => {
          if (!row) return undefined;
          // Needs the cfTunnelId the tunnel step just wrote, hence the re-read.
          await ensureApiserverAccess(row).catch((err: unknown) =>
            console.error(
              "[cluster-bootstrap] apiserver Access provisioning failed",
              { hostClusterId: updated.id },
              err,
            ),
          );
          return syncHostClusterAppDns(row);
        })
        .catch((err: unknown) =>
          console.error(
            "[cluster-bootstrap] app-DNS sync failed",
            { hostClusterId: updated.id },
            err,
          ),
        );
    }
    return {
      hostClusterId: updated.id,
      hostClusterSlug: updated.slug,
      bootstrapState: updated.bootstrapState,
    };
  },
};
