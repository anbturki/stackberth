import { asc, eq } from "drizzle-orm";
import { getDb } from "../client";
import {
  type ClusterBootstrapEventInsert,
  type ClusterBootstrapEventRow,
  clusterBootstrapEvent,
} from "../schema/cluster-bootstrap-events";
import { clusterBootstrapToken } from "../schema/cluster-bootstrap-tokens";

export type ClusterBootstrapEventWithRole = ClusterBootstrapEventRow & {
  requestedRole: string | null;
};

export const clusterBootstrapEventsRepository = {
  async create(
    input: ClusterBootstrapEventInsert,
  ): Promise<ClusterBootstrapEventRow> {
    const db = getDb();
    const [row] = await db
      .insert(clusterBootstrapEvent)
      .values(input)
      .returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  // Joins cluster_bootstrap_token to attribute each event to a server/agent
  // attempt. Left join: progress events posted before token exists (none today,
  // but defensive) still surface with role=null.
  async listByHostCluster(
    hostClusterId: string,
  ): Promise<ClusterBootstrapEventWithRole[]> {
    const db = getDb();
    const rows = await db
      .select({
        id: clusterBootstrapEvent.id,
        hostClusterId: clusterBootstrapEvent.hostClusterId,
        deviceCode: clusterBootstrapEvent.deviceCode,
        stage: clusterBootstrapEvent.stage,
        status: clusterBootstrapEvent.status,
        message: clusterBootstrapEvent.message,
        durationMs: clusterBootstrapEvent.durationMs,
        occurredAt: clusterBootstrapEvent.occurredAt,
        requestedRole: clusterBootstrapToken.requestedRole,
      })
      .from(clusterBootstrapEvent)
      .leftJoin(
        clusterBootstrapToken,
        eq(clusterBootstrapEvent.deviceCode, clusterBootstrapToken.deviceCode),
      )
      .where(eq(clusterBootstrapEvent.hostClusterId, hostClusterId))
      .orderBy(asc(clusterBootstrapEvent.occurredAt));
    return rows;
  },
};
