import { asc, eq } from "drizzle-orm";
import { getDb } from "../client";
import {
  type HostClusterAddonEventInsert,
  type HostClusterAddonEventRow,
  hostClusterAddonEvent,
} from "../schema/host-cluster-addon-events";

export const hostClusterAddonEventsRepository = {
  // ON CONFLICT DO NOTHING so log-tail re-reads dedupe on (addonId,stage,status).
  async upsertMany(
    inputs: HostClusterAddonEventInsert[],
  ): Promise<HostClusterAddonEventRow[]> {
    if (inputs.length === 0) return [];
    const db = getDb();
    return db
      .insert(hostClusterAddonEvent)
      .values(inputs)
      .onConflictDoNothing({
        target: [
          hostClusterAddonEvent.hostClusterAddonId,
          hostClusterAddonEvent.stage,
          hostClusterAddonEvent.status,
        ],
      })
      .returning();
  },

  async listByAddon(addonId: string): Promise<HostClusterAddonEventRow[]> {
    const db = getDb();
    return db
      .select()
      .from(hostClusterAddonEvent)
      .where(eq(hostClusterAddonEvent.hostClusterAddonId, addonId))
      .orderBy(asc(hostClusterAddonEvent.occurredAt));
  },
};
