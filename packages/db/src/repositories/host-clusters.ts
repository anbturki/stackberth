import {
  type CapacityAutosizeMode,
  type ClusterReachMode,
  HOST_CLUSTER_BOOTSTRAP_STATE,
  type HostClusterBootstrapState,
} from "@aliturki/stackberth-common/constants";
import type {
  ClusterTier,
  ResourceOverrides,
} from "@aliturki/stackberth-common/schemas";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { getDb } from "../client";
import {
  type HostClusterInsert,
  type HostClusterRow,
  hostCluster,
} from "../schema/host-clusters";

export type { HostClusterRow };

export type CreateHostClusterRow = Pick<
  HostClusterInsert,
  | "tenantId"
  | "slug"
  | "displayName"
  | "region"
  | "provider"
  | "tailscaleTag"
  | "reachMode"
  | "apiserverReachMode"
  | "ingressPublicIps"
  | "tier"
>;

export const hostClustersRepository = {
  async create(input: CreateHostClusterRow): Promise<HostClusterRow> {
    const db = getDb();
    const [row] = await db.insert(hostCluster).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  async getById(id: string): Promise<HostClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(hostCluster)
      .where(and(eq(hostCluster.id, id), isNull(hostCluster.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async getByCfTunnelId(cfTunnelId: string): Promise<HostClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(hostCluster)
      .where(
        and(
          eq(hostCluster.cfTunnelId, cfTunnelId),
          isNull(hostCluster.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async listAll(): Promise<HostClusterRow[]> {
    const db = getDb();
    return db.select().from(hostCluster).where(isNull(hostCluster.deletedAt));
  },

  async clearRegistryStorage(id: string): Promise<HostClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .update(hostCluster)
      .set({
        registryStorageBucket: null,
        registryStorageEndpoint: null,
        registryStorageCredsEncryptedB64: null,
        updatedAt: new Date(),
      })
      .where(eq(hostCluster.id, id))
      .returning();
    return row ?? null;
  },

  async getActiveByTenant(tenantId: string): Promise<HostClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(hostCluster)
      .where(
        and(
          eq(hostCluster.tenantId, tenantId),
          eq(hostCluster.bootstrapState, HOST_CLUSTER_BOOTSTRAP_STATE.active),
          isNull(hostCluster.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async attachBootstrapOauthClient(input: {
    id: string;
    oauthClientId: string;
    encryptedOauthClientSecret: string;
    // Null for apiserverReachMode=cf-tunnel-access: the Tailscale operator
    // exists only to serve the API-server proxy, so tunnel-mode clusters never
    // issue it an OAuth client.
    operatorOauthClientId: string | null;
    encryptedOperatorOauthClientSecret: string | null;
  }): Promise<HostClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .update(hostCluster)
      .set({
        tailscaleOauthClientId: input.oauthClientId,
        tailscaleOauthClientSecretEncryptedB64:
          input.encryptedOauthClientSecret,
        tailscaleOperatorOauthClientId: input.operatorOauthClientId,
        tailscaleOperatorOauthClientSecretEncryptedB64:
          input.encryptedOperatorOauthClientSecret,
        bootstrapState: HOST_CLUSTER_BOOTSTRAP_STATE.ready,
        bootstrapError: null,
        updatedAt: new Date(),
      })
      .where(and(eq(hostCluster.id, input.id), isNull(hostCluster.deletedAt)))
      .returning();
    return row ?? null;
  },

  async attachKubeconfig(input: {
    id: string;
    encryptedKubeconfig: string;
    encryptedK3sJoinToken?: string;
    transitionToActive?: boolean;
    // Optimistic concurrency: UPDATE only matches if current state equals this.
    fromState?: HostClusterBootstrapState;
  }): Promise<HostClusterRow | null> {
    const db = getDb();
    const baseSet = {
      kubeconfigEncryptedB64: input.encryptedKubeconfig,
      kubeconfigAttachedAt: new Date(),
      updatedAt: new Date(),
      ...(input.encryptedK3sJoinToken
        ? { k3sJoinTokenEncryptedB64: input.encryptedK3sJoinToken }
        : {}),
    };
    const set = input.transitionToActive
      ? {
          ...baseSet,
          bootstrapState: HOST_CLUSTER_BOOTSTRAP_STATE.active,
          bootstrapError: null,
        }
      : baseSet;
    const whereClauses = [
      eq(hostCluster.id, input.id),
      isNull(hostCluster.deletedAt),
    ];
    if (input.fromState) {
      whereClauses.push(eq(hostCluster.bootstrapState, input.fromState));
    } else if (input.transitionToActive) {
      whereClauses.push(
        inArray(hostCluster.bootstrapState, [
          HOST_CLUSTER_BOOTSTRAP_STATE.ready,
          HOST_CLUSTER_BOOTSTRAP_STATE.active,
          HOST_CLUSTER_BOOTSTRAP_STATE.failed,
        ]),
      );
    }
    const [row] = await db
      .update(hostCluster)
      .set(set)
      .where(and(...whereClauses))
      .returning();
    return row ?? null;
  },

  // Never demote an already-active cluster: late install.sh EXIT trap can fire
  // after handback already flipped the row to active.
  async setFailed(input: {
    id: string;
    error: string;
  }): Promise<HostClusterRow | null> {
    const db = getDb();
    const [row] = await db
      .update(hostCluster)
      .set({
        bootstrapState: HOST_CLUSTER_BOOTSTRAP_STATE.failed,
        bootstrapError: input.error,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(hostCluster.id, input.id),
          isNull(hostCluster.deletedAt),
          ne(hostCluster.bootstrapState, HOST_CLUSTER_BOOTSTRAP_STATE.active),
        ),
      )
      .returning();
    return row ?? null;
  },

  async update(input: {
    id: string;
    displayName?: string;
    tenantId?: string;
    tailscaleTag?: string;
    reachMode?: ClusterReachMode;
    ingressPublicIps?: string[];
    cfTunnelId?: string | null;
    cfTunnelTokenEncryptedB64?: string | null;
    cfAccessAppId?: string | null;
    cfAccessServiceTokenId?: string | null;
    cfAccessClientId?: string | null;
    cfAccessClientSecretEncryptedB64?: string | null;
    registryHost?: string | null;
    capacityAutosizeMode?: CapacityAutosizeMode;
    tier?: ClusterTier;
    resourceOverrides?: ResourceOverrides | null;
  }): Promise<HostClusterRow | null> {
    const db = getDb();
    const set: Partial<HostClusterInsert> = { updatedAt: new Date() };
    if (input.displayName !== undefined) set.displayName = input.displayName;
    if (input.tenantId !== undefined) set.tenantId = input.tenantId;
    if (input.tailscaleTag !== undefined) set.tailscaleTag = input.tailscaleTag;
    if (input.reachMode !== undefined) set.reachMode = input.reachMode;
    if (input.ingressPublicIps !== undefined)
      set.ingressPublicIps = input.ingressPublicIps;
    if (input.cfTunnelId !== undefined) set.cfTunnelId = input.cfTunnelId;
    if (input.cfTunnelTokenEncryptedB64 !== undefined)
      set.cfTunnelTokenEncryptedB64 = input.cfTunnelTokenEncryptedB64;
    if (input.cfAccessAppId !== undefined)
      set.cfAccessAppId = input.cfAccessAppId;
    if (input.cfAccessServiceTokenId !== undefined)
      set.cfAccessServiceTokenId = input.cfAccessServiceTokenId;
    if (input.cfAccessClientId !== undefined)
      set.cfAccessClientId = input.cfAccessClientId;
    if (input.cfAccessClientSecretEncryptedB64 !== undefined)
      set.cfAccessClientSecretEncryptedB64 =
        input.cfAccessClientSecretEncryptedB64;
    if (input.registryHost !== undefined) set.registryHost = input.registryHost;
    if (input.capacityAutosizeMode !== undefined)
      set.capacityAutosizeMode = input.capacityAutosizeMode;
    if (input.tier !== undefined) set.tier = input.tier;
    if (input.resourceOverrides !== undefined)
      set.resourceOverrides = input.resourceOverrides;
    const [row] = await db
      .update(hostCluster)
      .set(set)
      .where(and(eq(hostCluster.id, input.id), isNull(hostCluster.deletedAt)))
      .returning();
    return row ?? null;
  },

  async softDelete(id: string): Promise<boolean> {
    const db = getDb();
    const [row] = await db
      .update(hostCluster)
      .set({ deletedAt: new Date() })
      .where(and(eq(hostCluster.id, id), isNull(hostCluster.deletedAt)))
      .returning({ id: hostCluster.id });
    return !!row;
  },
};
