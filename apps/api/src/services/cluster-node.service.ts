import { HOST_CLUSTER_BOOTSTRAP_STATE } from "@aliturki/stackberth-common/constants";
import {
  CLUSTER_NODE_JOIN_STATE,
  CLUSTER_NODE_ROLE,
  type ClusterNode,
  type JoinCredentialsResponse,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  type ClusterNodeRow,
  clusterBootstrapTokensRepository,
  clusterNodesRepository,
  decryptPayload,
  type HostClusterRow,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import { resolveAgentJoinAddress } from "../lib/agent-join-address";
import { isUniqueViolation } from "../lib/db-errors";
import {
  BadRequestError,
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
import { APISERVER_TIMEOUT_MS, withTimeout } from "../lib/with-timeout";
import { clusterTailscaleHostname } from "./cluster-bootstrap.service";

const AUTH_KEY_TTL_SECONDS = 30 * 60;
// POST /keys description only accepts [a-zA-Z0-9 -]; punctuation 400s.
const TAILSCALE_DESCRIPTION_MAX = 50;
const TAILSCALE_DESCRIPTION_PATTERN = /[^a-z0-9 -]/gi;
const HTTP_NOT_FOUND = 404;

function sanitizeTailscaleDescription(s: string): string {
  return s
    .slice(0, TAILSCALE_DESCRIPTION_MAX)
    .replace(TAILSCALE_DESCRIPTION_PATTERN, "-");
}

async function resolveK3sJoinUrl(cluster: HostClusterRow): Promise<string> {
  let nodes: k8s.V1Node[];
  try {
    const client = await getHostClusterRegistry().get(cluster.id);
    nodes = await withTimeout(
      k8s.listNodes(client),
      APISERVER_TIMEOUT_MS,
      "listNodes",
    );
  } catch (err) {
    console.error(
      "[cluster-node] cannot reach cluster to resolve join address",
      {
        hostClusterId: cluster.id,
        err: errorMessage(err),
      },
    );
    throw new InternalError(
      "could not reach the cluster to determine its join address",
      "cluster_node.apiserver_unreachable",
    );
  }

  const url = resolveAgentJoinAddress(nodes, clusterTailscaleHostname(cluster));
  if (!url) {
    throw new InternalError(
      "cluster server node has no usable address to join against",
      "cluster_node.server_address_unresolved",
    );
  }
  return url;
}

// Idempotent against concurrent /issue-join calls racing the partial unique
// index on (host_cluster_id, hostname) WHERE deleted_at IS NULL.
async function upsertAgentNode(
  hostClusterId: string,
  hostname: string,
): Promise<ClusterNodeRow> {
  const existing = await clusterNodesRepository.getByHostClusterHostname(
    hostClusterId,
    hostname,
  );
  if (existing) return existing;
  try {
    return await clusterNodesRepository.create({
      hostClusterId,
      role: CLUSTER_NODE_ROLE.agent,
      hostname,
      joinState: CLUSTER_NODE_JOIN_STATE.joining,
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      const adopted = await clusterNodesRepository.getByHostClusterHostname(
        hostClusterId,
        hostname,
      );
      if (adopted) return adopted;
    }
    throw err;
  }
}

function serializeClusterNode(row: ClusterNodeRow): ClusterNode {
  return {
    id: row.id,
    hostClusterId: row.hostClusterId,
    role: row.role as ClusterNode["role"],
    hostname: row.hostname,
    k3sNodeName: row.k3sNodeName,
    joinState: row.joinState,
    joinError: row.joinError,
    joinedAt: row.joinedAt?.toISOString() ?? null,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

// Self-heal: insert the server-role row for clusters bootstrapped before
// cluster_node existed. Race-safe via the partial unique index.
async function backfillServerNodeIfMissing(
  cluster: Awaited<ReturnType<typeof hostClustersRepository.getById>>,
): Promise<void> {
  if (
    !cluster ||
    cluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active
  )
    return;
  const hostname = clusterTailscaleHostname(cluster);
  const serverRow = await clusterNodesRepository.getByHostClusterHostname(
    cluster.id,
    hostname,
  );
  if (serverRow) return;
  try {
    await clusterNodesRepository.create({
      hostClusterId: cluster.id,
      role: CLUSTER_NODE_ROLE.server,
      hostname,
      joinState: CLUSTER_NODE_JOIN_STATE.ready,
      joinedAt: cluster.kubeconfigAttachedAt ?? new Date(),
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
  }
}

export const clusterNodeService = {
  async listForHostCluster(hostClusterId: string): Promise<ClusterNode[]> {
    const cluster = await hostClustersRepository.getById(hostClusterId);
    if (!cluster) throw new NotFoundError("HostCluster");
    await backfillServerNodeIfMissing(cluster);
    const rows = await clusterNodesRepository.listByHostCluster(hostClusterId);
    return rows.map(serializeClusterNode);
  },

  async issueJoinCredentials(input: {
    deviceCode: string;
    userId: string;
    hostname: string;
  }): Promise<JoinCredentialsResponse> {
    const pending =
      await clusterBootstrapTokensRepository.getActiveByDeviceCode(
        input.deviceCode,
      );
    if (!pending) throw new NotFoundError("ClusterBootstrapToken");
    if (pending.approvedByUserId !== input.userId) {
      throw new UnauthorizedError("device_auth.bearer_user_mismatch");
    }
    if (pending.requestedRole !== CLUSTER_NODE_ROLE.agent) {
      throw new BadRequestError(
        `bootstrap token role is '${pending.requestedRole}', not 'agent'; use /issue for server bootstrap`,
        "device_auth.token_role_mismatch",
      );
    }

    const cluster = await hostClustersRepository.getById(pending.hostClusterId);
    if (!cluster) throw new NotFoundError("HostCluster");
    if (cluster.deletedAt) {
      throw new BadRequestError(
        "host cluster has been deleted",
        "device_auth.cluster_deleted",
      );
    }
    if (cluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active) {
      throw new BadRequestError(
        `agent join requires bootstrapState='active', got '${cluster.bootstrapState}'`,
        "device_auth.cluster_not_active",
      );
    }
    if (!cluster.k3sJoinTokenEncryptedB64) {
      throw new BadRequestError(
        "host cluster has no stored K3s join token",
        "device_auth.cluster_missing_join_token",
      );
    }
    if (
      !cluster.tailscaleOauthClientId ||
      !cluster.tailscaleOauthClientSecretEncryptedB64
    ) {
      throw new InternalError(
        "host cluster missing tailscale bootstrap credentials despite active state",
      );
    }

    // Reject collision with the server's tailnet hostname OR bare slug -
    // both forms are in the server's tls-sans, an agent stealing either
    // shadows the apiserver address.
    const serverHostname = clusterTailscaleHostname(cluster);
    if (input.hostname === serverHostname || input.hostname === cluster.slug) {
      throw new BadRequestError(
        `hostname '${input.hostname}' collides with the cluster server`,
        "cluster_node.hostname_collision",
      );
    }

    // Before the auth-key + markConsumed side effects: an unreachable apiserver
    // here means we cannot name a joinable address, and burning the single-use
    // device token on that would force a fresh operator approval to retry.
    const k3sUrl = await resolveK3sJoinUrl(cluster);

    let tailscaleClientSecret: string;
    let k3sJoinToken: string;
    try {
      [tailscaleClientSecret, k3sJoinToken] = await Promise.all([
        decryptPayload(cluster.tailscaleOauthClientSecretEncryptedB64),
        decryptPayload(cluster.k3sJoinTokenEncryptedB64),
      ]);
    } catch (err) {
      console.error("[cluster-node] decrypt failed for host cluster", {
        hostClusterId: cluster.id,
        hostClusterSlug: cluster.slug,
        errName: err instanceof Error ? err.name : "unknown",
      });
      throw new InternalError(
        "failed to decrypt host cluster credentials",
        "host_cluster.decrypt_failed",
      );
    }

    // Issue auth-key before markConsumed (mirrors fetchCredentials). A
    // concurrent loser forfeits a tag-restricted, single-use, 30-min key.
    const ts = getPerClusterTailscaleClient({
      clientId: cluster.tailscaleOauthClientId,
      clientSecret: tailscaleClientSecret,
    });
    await sweepStaleAuthKeys(ts, cluster.tailscaleTag);
    const issued = await ts.authKeys.create({
      description: sanitizeTailscaleDescription(
        `agent ${cluster.slug} ${input.hostname}`,
      ),
      tags: [cluster.tailscaleTag],
      reusable: false,
      ephemeral: false,
      preauthorized: true,
      expirySeconds: AUTH_KEY_TTL_SECONDS,
    });

    const consumed = await clusterBootstrapTokensRepository.markConsumed(
      input.deviceCode,
    );
    if (!consumed) {
      throw new UnauthorizedError("device_auth.token_already_consumed");
    }

    const node = await upsertAgentNode(cluster.id, input.hostname);

    return {
      hostClusterId: cluster.id,
      hostClusterSlug: cluster.slug,
      tailscaleTag: cluster.tailscaleTag,
      tailscaleHostname: clusterTailscaleHostname(cluster),
      tailscaleAuthKey: issued.key,
      k3sUrl,
      k3sJoinToken,
      clusterNodeId: node.id,
    };
  },

  // Best-effort `kubectl delete node` then DB soft-delete. Server-role rows
  // are refused: deleting the control-plane node bricks the apiserver. K8s
  // 404 = node already gone, ignored.
  async deleteForHostCluster(
    hostClusterId: string,
    nodeId: string,
  ): Promise<void> {
    const cluster = await hostClustersRepository.getById(hostClusterId);
    if (!cluster) throw new NotFoundError("HostCluster");
    const node = await clusterNodesRepository.getById(nodeId);
    if (!node || node.hostClusterId !== hostClusterId) {
      throw new NotFoundError("ClusterNode");
    }
    if (node.role === CLUSTER_NODE_ROLE.server) {
      throw new BadRequestError(
        "cannot delete the server node; deleting it would brick the apiserver",
        "cluster_node.cannot_delete_server",
      );
    }
    const k3sNodeName = node.k3sNodeName ?? node.hostname;
    if (cluster.kubeconfigEncryptedB64) {
      try {
        const client = await getHostClusterRegistry().get(cluster.id);
        await k8s.deleteNode(client, k3sNodeName);
      } catch (err) {
        if (!isNotFoundError(err)) {
          console.warn(
            "[cluster-node] k8s delete failed, continuing with DB soft-delete",
            { hostClusterId, nodeId, k3sNodeName },
            errorMessage(err),
          );
        }
      }
    }
    await clusterNodesRepository.softDelete(nodeId);
  },
};

function isNotFoundError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { code?: unknown; statusCode?: unknown };
  return e.code === HTTP_NOT_FOUND || e.statusCode === HTTP_NOT_FOUND;
}
