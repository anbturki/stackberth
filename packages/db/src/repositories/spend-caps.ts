import type { MeterKind } from "@aliturki/stackberth-common/constants";
import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "../client";
import {
  type NewSpendCapRow,
  type SpendCapRow,
  spendCap,
} from "../schema/spend-caps";

export type { SpendCapRow };

type SpendCapUpsert = Pick<
  NewSpendCapRow,
  "organizationId" | "meterKind" | "capAmount" | "pauseAtCap"
>;

export const spendCapsRepository = {
  // Upsert one meter's cap: setting a cap on a kind that already has one replaces
  // its amount + pause flag and stamps updatedAt. Alert-dedup state is left as-is
  // so re-saving the same crossing does not re-alert.
  async upsert(input: SpendCapUpsert): Promise<SpendCapRow> {
    const db = getDb();
    const [row] = await db
      .insert(spendCap)
      .values({ ...input, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [spendCap.organizationId, spendCap.meterKind],
        set: {
          capAmount: input.capAmount,
          pauseAtCap: input.pauseAtCap,
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!row) throw new Error("spend-cap upsert returned no row");
    return row;
  },

  async listByOrg(orgId: OrgId): Promise<SpendCapRow[]> {
    const db = getDb();
    return db
      .select()
      .from(spendCap)
      .where(eq(spendCap.organizationId, orgId))
      .orderBy(asc(spendCap.meterKind));
  },

  // Remove a meter's cap. Returns true when a row was deleted (the meter had a
  // cap), false when there was nothing to clear.
  async deleteByMeter(orgId: OrgId, meterKind: MeterKind): Promise<boolean> {
    const db = getDb();
    const deleted = await db
      .delete(spendCap)
      .where(
        and(
          eq(spendCap.organizationId, orgId),
          eq(spendCap.meterKind, meterKind),
        ),
      )
      .returning({ id: spendCap.id });
    return deleted.length > 0;
  },

  // Every active cap across all orgs - the periodic reconcile groups these by org
  // to evaluate and (optionally) pause. Small today (opt-in); revisit paging if
  // caps grow large.
  async listAll(): Promise<SpendCapRow[]> {
    const db = getDb();
    return db.select().from(spendCap).orderBy(asc(spendCap.organizationId));
  },

  // Record that `threshold` was announced for the current window so the next poll
  // does not re-alert it. `windowStart` marks which window the notification
  // belongs to; a later window resets the dedup.
  async markNotified(
    id: string,
    threshold: number,
    windowStart: Date,
  ): Promise<void> {
    const db = getDb();
    await db
      .update(spendCap)
      .set({ notifiedThreshold: threshold, notifiedWindowStart: windowStart })
      .where(eq(spendCap.id, id));
  },
};
