import { and, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "../client";
import {
  type ClusterBootstrapTokenRow,
  clusterBootstrapToken,
} from "../schema/cluster-bootstrap-tokens";

export type { ClusterBootstrapTokenRow };

export const clusterBootstrapTokensRepository = {
  async create(input: {
    hostClusterId: string;
    deviceCode: string;
    approvedByUserId: string;
    requestedRole: string;
    expiresAt: Date;
  }): Promise<ClusterBootstrapTokenRow> {
    const db = getDb();
    const [row] = await db
      .insert(clusterBootstrapToken)
      .values(input)
      .returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  // Returns the row regardless of consumed_at, as long as it hasn't expired.
  // Used by the handback path which needs to see a CONSUMED token (proves
  // /credentials was already called).
  async getByDeviceCode(
    deviceCode: string,
  ): Promise<ClusterBootstrapTokenRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(clusterBootstrapToken)
      .where(
        and(
          eq(clusterBootstrapToken.deviceCode, deviceCode),
          gt(clusterBootstrapToken.expiresAt, sql`now()`),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async getActiveByDeviceCode(
    deviceCode: string,
  ): Promise<ClusterBootstrapTokenRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(clusterBootstrapToken)
      .where(
        and(
          eq(clusterBootstrapToken.deviceCode, deviceCode),
          isNull(clusterBootstrapToken.consumedAt),
          gt(clusterBootstrapToken.expiresAt, sql`now()`),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  // Atomic single-use consume: only flips consumed_at if it's still NULL.
  // Returns the row only if WE were the consumer; null if already consumed
  // or expired - the caller must treat null as "token already used".
  async markConsumed(
    deviceCode: string,
  ): Promise<ClusterBootstrapTokenRow | null> {
    const db = getDb();
    const [row] = await db
      .update(clusterBootstrapToken)
      .set({ consumedAt: new Date() })
      .where(
        and(
          eq(clusterBootstrapToken.deviceCode, deviceCode),
          isNull(clusterBootstrapToken.consumedAt),
          gt(clusterBootstrapToken.expiresAt, sql`now()`),
        ),
      )
      .returning();
    return row ?? null;
  },

  async deleteByDeviceCode(deviceCode: string): Promise<void> {
    const db = getDb();
    await db
      .delete(clusterBootstrapToken)
      .where(eq(clusterBootstrapToken.deviceCode, deviceCode));
  },

  // Same atomic single-use shape as markConsumed; flips handback_consumed_at
  // only if still NULL, returning the row only to the winner. Also requires
  // consumed_at IS NOT NULL: handback is only valid after /credentials.
  // Caller must treat null as "already handed back, expired, or credentials
  // not yet fetched".
  async markHandbackConsumed(
    deviceCode: string,
  ): Promise<ClusterBootstrapTokenRow | null> {
    const db = getDb();
    const [row] = await db
      .update(clusterBootstrapToken)
      .set({ handbackConsumedAt: new Date() })
      .where(
        and(
          eq(clusterBootstrapToken.deviceCode, deviceCode),
          isNull(clusterBootstrapToken.handbackConsumedAt),
          isNotNull(clusterBootstrapToken.consumedAt),
          gt(clusterBootstrapToken.expiresAt, sql`now()`),
        ),
      )
      .returning();
    return row ?? null;
  },
};
