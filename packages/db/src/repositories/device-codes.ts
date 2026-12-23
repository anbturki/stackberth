import { and, eq } from "drizzle-orm";
import { getDb } from "../client";
import { deviceCode } from "../schema/auth";

export type DeviceCodePendingRow = {
  deviceCode: string;
  userCode: string;
  status: string;
  clientId: string | null;
  scope: string | null;
  expiresAt: Date;
};

// Read-only: Better Auth's deviceAuthorization plugin owns writes/deletes
// for this table. We only query the pending row, by either the user-facing
// userCode (admin approval path) or to fetch the deviceCode value to bind
// into our own cluster_bootstrap_token.
export const deviceCodesRepository = {
  async getPendingByUserCode(
    cleanCode: string,
  ): Promise<DeviceCodePendingRow | null> {
    const db = getDb();
    const [row] = await db
      .select({
        deviceCode: deviceCode.deviceCode,
        userCode: deviceCode.userCode,
        status: deviceCode.status,
        clientId: deviceCode.clientId,
        scope: deviceCode.scope,
        expiresAt: deviceCode.expiresAt,
      })
      .from(deviceCode)
      .where(
        and(
          eq(deviceCode.userCode, cleanCode),
          eq(deviceCode.status, "pending"),
        ),
      )
      .limit(1);
    return row ?? null;
  },
};
