import type { PreflightSummary } from "@aliturki/stackberth-common/schemas";
import { and, eq, gt, sql } from "drizzle-orm";
import { getDb } from "../client";
import { deviceAuthIntent } from "../schema/device-auth-intents";

export type DeviceAuthIntentRecord = {
  userCode: string;
  hostClusterId: string;
  requestedRole: string;
  preflightSummary: PreflightSummary | null;
  expiresAt: Date;
  createdAt: Date;
};

export const deviceAuthIntentsRepository = {
  async create(input: {
    userCode: string;
    hostClusterId: string;
    requestedRole: string;
    preflightSummary?: PreflightSummary;
    expiresAt: Date;
  }): Promise<void> {
    const db = getDb();
    await db.insert(deviceAuthIntent).values({
      userCode: input.userCode,
      hostClusterId: input.hostClusterId,
      requestedRole: input.requestedRole,
      preflightSummary: input.preflightSummary ?? null,
      expiresAt: input.expiresAt,
    });
  },

  async getByUserCode(
    userCode: string,
  ): Promise<DeviceAuthIntentRecord | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(deviceAuthIntent)
      .where(
        and(
          eq(deviceAuthIntent.userCode, userCode),
          gt(deviceAuthIntent.expiresAt, sql`now()`),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async deleteByUserCode(userCode: string): Promise<void> {
    const db = getDb();
    await db
      .delete(deviceAuthIntent)
      .where(eq(deviceAuthIntent.userCode, userCode));
  },
};
