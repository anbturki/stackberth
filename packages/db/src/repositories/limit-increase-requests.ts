import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { desc, eq } from "drizzle-orm";
import { getDb } from "../client";
import {
  type LimitIncreaseRequestRow,
  limitIncreaseRequest,
  type NewLimitIncreaseRequestRow,
} from "../schema/limit-increase-requests";

export type { LimitIncreaseRequestRow };

export const limitIncreaseRequestsRepository = {
  async create(
    input: NewLimitIncreaseRequestRow,
  ): Promise<LimitIncreaseRequestRow> {
    const db = getDb();
    const [row] = await db
      .insert(limitIncreaseRequest)
      .values(input)
      .returning();
    if (!row) throw new Error("limit-increase-request insert returned no row");
    return row;
  },

  async listByOrg(orgId: OrgId): Promise<LimitIncreaseRequestRow[]> {
    const db = getDb();
    return db
      .select()
      .from(limitIncreaseRequest)
      .where(eq(limitIncreaseRequest.organizationId, orgId))
      .orderBy(desc(limitIncreaseRequest.createdAt));
  },
};
