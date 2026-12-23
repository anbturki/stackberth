// Org-scoped "request limit increase" (Usage page action). Persists a durable
// request a platform admin reviews out of band and returns a curated receipt.
// No admin notification channel is wired yet, so it also emits a structured
// server log (internal, SRE-read - never surfaced to the tenant); a real
// notification is a follow-up. AI agents reach the same path via the
// request_limit_increase MCP tool.

import type { LimitIncreaseRequestStatus } from "@aliturki/stackberth-common/constants";
import type {
  LimitIncreaseRequestInput,
  OrgId,
} from "@aliturki/stackberth-common/schemas";
import { limitIncreaseRequestsRepository } from "@aliturki/stackberth-db";

export type LimitIncreaseReceipt = {
  id: string;
  status: LimitIncreaseRequestStatus;
  createdAt: Date;
};

export const limitIncreaseService = {
  async create(
    orgId: OrgId,
    userId: string,
    input: LimitIncreaseRequestInput,
  ): Promise<LimitIncreaseReceipt> {
    const row = await limitIncreaseRequestsRepository.create({
      organizationId: orgId,
      meterKind: input.meterKind ?? null,
      requestedLimit: input.requestedLimit ?? null,
      note: input.note,
      createdBy: userId,
    });
    console.info(
      `[limit-increase] request ${row.id} org=${orgId} meter=${input.meterKind ?? "general"} requested=${input.requestedLimit ?? "n/a"}`,
    );
    return { id: row.id, status: row.status, createdAt: row.createdAt };
  },
};
