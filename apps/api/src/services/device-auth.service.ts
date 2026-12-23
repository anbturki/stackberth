import { auth } from "@aliturki/stackberth-auth";
import { HOST_CLUSTER_BOOTSTRAP_STATE } from "@aliturki/stackberth-common/constants";
import {
  CLUSTER_NODE_ROLE,
  type ClusterNodeRole,
  type PreflightSummary,
} from "@aliturki/stackberth-common/schemas";
import {
  clusterBootstrapTokensRepository,
  deviceAuthIntentsRepository,
  deviceCodesRepository,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import { BadRequestError, NotFoundError } from "../lib/errors";

const BOOTSTRAP_TOKEN_TTL_MS = 60 * 60 * 1000;

export const deviceAuthService = {
  // install.sh calls this right after Better Auth issues a user_code, so
  // admin approval is one-click (no cluster picker). Intent rows live until
  // approve/deny/expiry.
  async bindIntent(input: {
    userCode: string;
    hostClusterId: string;
    role: ClusterNodeRole;
    preflightSummary?: PreflightSummary;
  }): Promise<{
    hostClusterId: string;
    hostClusterSlug: string;
    role: ClusterNodeRole;
  }> {
    const cleanCode = input.userCode.replace(/-/g, "");
    const pending = await deviceCodesRepository.getPendingByUserCode(cleanCode);
    if (!pending) {
      throw new NotFoundError("DeviceCode");
    }
    const cluster = await hostClustersRepository.getById(input.hostClusterId);
    if (!cluster) throw new NotFoundError("HostCluster");
    // Server: state='ready' (first-time) or 'active' (repair re-run - refreshes
    // kubeconfig + K3s token on /handback so cert rotations, EC2 stop/start,
    // and other drift are recoverable by re-running install.sh on the box).
    // Agent: state='active' AND a stored K3s join token (no agent can join
    // until a server's handback has captured the token).
    if (input.role === CLUSTER_NODE_ROLE.server) {
      const allowed =
        cluster.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.ready ||
        cluster.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.active;
      if (!allowed) {
        throw new BadRequestError(
          `host cluster bootstrapState is '${cluster.bootstrapState}'; server-binding requires 'ready' or 'active'`,
          "device_auth.cluster_not_ready",
        );
      }
    } else {
      if (cluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active) {
        throw new BadRequestError(
          `host cluster bootstrapState is '${cluster.bootstrapState}'; agent-binding requires 'active'`,
          "device_auth.cluster_not_active",
        );
      }
      if (!cluster.k3sJoinTokenEncryptedB64) {
        throw new BadRequestError(
          "host cluster has no stored K3s join token. The cluster server must re-run install.sh on the box before agents can join.",
          "device_auth.cluster_missing_join_token",
        );
      }
    }
    await deviceAuthIntentsRepository.deleteByUserCode(cleanCode);
    await deviceAuthIntentsRepository.create({
      userCode: cleanCode,
      hostClusterId: cluster.id,
      requestedRole: input.role,
      preflightSummary: input.preflightSummary,
      expiresAt: pending.expiresAt,
    });
    return {
      hostClusterId: cluster.id,
      hostClusterSlug: cluster.slug,
      role: input.role,
    };
  },

  async approve(input: {
    userCode: string;
    approvedByUserId: string;
    requestHeaders: Headers;
  }): Promise<{ hostClusterId: string; hostClusterSlug: string }> {
    const cleanCode = input.userCode.replace(/-/g, "");
    const intent = await deviceAuthIntentsRepository.getByUserCode(cleanCode);
    if (!intent) {
      throw new BadRequestError(
        "no device-auth intent for this code; was the box's install.sh run against this console?",
        "device_auth.intent_missing",
      );
    }
    const cluster = await hostClustersRepository.getById(intent.hostClusterId);
    if (!cluster) throw new NotFoundError("HostCluster");
    // Re-check role-specific state at approve time: state may have changed
    // since bindIntent. Server approval allows 'ready' (first-time) and
    // 'active' (re-run self-heal); agent requires 'active'.
    if (intent.requestedRole === CLUSTER_NODE_ROLE.server) {
      const allowed =
        cluster.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.ready ||
        cluster.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.active;
      if (!allowed) {
        throw new BadRequestError(
          `host cluster bootstrapState is '${cluster.bootstrapState}'; server approval requires 'ready' or 'active'`,
          "device_auth.cluster_not_ready",
        );
      }
    } else if (cluster.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.active) {
      throw new BadRequestError(
        `host cluster bootstrapState is '${cluster.bootstrapState}'; agent approval requires 'active'`,
        "device_auth.cluster_not_active",
      );
    }

    const pending = await deviceCodesRepository.getPendingByUserCode(cleanCode);
    if (!pending) throw new NotFoundError("DeviceCode");

    await clusterBootstrapTokensRepository.create({
      hostClusterId: cluster.id,
      deviceCode: pending.deviceCode,
      approvedByUserId: input.approvedByUserId,
      requestedRole: intent.requestedRole,
      expiresAt: new Date(Date.now() + BOOTSTRAP_TOKEN_TTL_MS),
    });

    // Roll back our binding if Better Auth's approve fails; the unique
    // constraint on cluster_bootstrap_token.device_code would otherwise
    // block any retry of the same userCode -> hostCluster mapping.
    try {
      await auth.api.deviceApprove({
        body: { userCode: input.userCode },
        headers: input.requestHeaders,
      });
    } catch (err) {
      await clusterBootstrapTokensRepository
        .deleteByDeviceCode(pending.deviceCode)
        .catch((cleanupErr) => {
          console.warn(
            "[device-auth-approve] orphan cleanup failed",
            pending.deviceCode.slice(0, 8),
            cleanupErr instanceof Error ? cleanupErr.message : cleanupErr,
          );
        });
      throw err;
    }

    await deviceAuthIntentsRepository.deleteByUserCode(cleanCode);
    return { hostClusterId: cluster.id, hostClusterSlug: cluster.slug };
  },

  async deny(input: {
    userCode: string;
    requestHeaders: Headers;
  }): Promise<void> {
    const cleanCode = input.userCode.replace(/-/g, "");
    await auth.api.deviceDeny({
      body: { userCode: input.userCode },
      headers: input.requestHeaders,
    });
    await deviceAuthIntentsRepository.deleteByUserCode(cleanCode);
  },
};
