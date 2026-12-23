import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "../client";
import {
  type ClusterNodeInsert,
  type ClusterNodeRow,
  clusterNode,
} from "../schema/cluster-nodes";

export const clusterNodesRepository = {
  async create(input: ClusterNodeInsert): Promise<ClusterNodeRow> {
    const db = getDb();
    const [row] = await db.insert(clusterNode).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  async getById(id: string): Promise<ClusterNodeRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(clusterNode)
      .where(and(eq(clusterNode.id, id), isNull(clusterNode.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async getByHostClusterHostname(
    hostClusterId: string,
    hostname: string,
  ): Promise<ClusterNodeRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(clusterNode)
      .where(
        and(
          eq(clusterNode.hostClusterId, hostClusterId),
          eq(clusterNode.hostname, hostname),
          isNull(clusterNode.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async listByHostCluster(hostClusterId: string): Promise<ClusterNodeRow[]> {
    const db = getDb();
    return db
      .select()
      .from(clusterNode)
      .where(
        and(
          eq(clusterNode.hostClusterId, hostClusterId),
          isNull(clusterNode.deletedAt),
        ),
      )
      .orderBy(asc(clusterNode.createdAt));
  },

  async update(
    id: string,
    patch: Partial<
      Pick<
        ClusterNodeRow,
        | "joinState"
        | "joinError"
        | "joinedAt"
        | "lastSeenAt"
        | "k3sNodeName"
        | "hostname"
        | "publicIp"
      >
    >,
  ): Promise<ClusterNodeRow | null> {
    const db = getDb();
    const [row] = await db
      .update(clusterNode)
      .set(patch)
      .where(and(eq(clusterNode.id, id), isNull(clusterNode.deletedAt)))
      .returning();
    return row ?? null;
  },

  async softDelete(id: string): Promise<void> {
    const db = getDb();
    await db
      .update(clusterNode)
      .set({ deletedAt: new Date() })
      .where(and(eq(clusterNode.id, id), isNull(clusterNode.deletedAt)));
  },

  async markAllNotReadyByHostCluster(hostClusterId: string): Promise<number> {
    const db = getDb();
    const rows = await db
      .update(clusterNode)
      .set({ joinState: "notReady" })
      .where(
        and(
          eq(clusterNode.hostClusterId, hostClusterId),
          isNull(clusterNode.deletedAt),
        ),
      )
      .returning({ id: clusterNode.id });
    return rows.length;
  },

  async softDeleteByHostCluster(hostClusterId: string): Promise<number> {
    const db = getDb();
    const rows = await db
      .update(clusterNode)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(clusterNode.hostClusterId, hostClusterId),
          isNull(clusterNode.deletedAt),
        ),
      )
      .returning({ id: clusterNode.id });
    return rows.length;
  },
};
