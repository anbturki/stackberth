// Per-org wrapped DEK lookup + lazy create. The DEK itself never crosses
// the API boundary: the caller passes plaintext into encryptValue and
// gets ciphertext back. unwrapDek is invoked inside helpers that need to
// decrypt for a specific request.
//
// onConflictDoNothing on insert: handles the race where two writes for
// the same org arrive simultaneously and both try to create a DEK; the
// second loses the insert race but reads the winning row on the
// follow-up SELECT.

import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { eq } from "drizzle-orm";
import { getDb } from "../client";
import { generateDekRaw, unwrapDek, wrapDek } from "../envelope";
import { organizationSecretDek } from "../schema/organization-secret-dek";

export const organizationSecretDekRepository = {
  async getWrapped(orgId: OrgId): Promise<Buffer | null> {
    const db = getDb();
    const [row] = await db
      .select({ dekWrapped: organizationSecretDek.dekWrapped })
      .from(organizationSecretDek)
      .where(eq(organizationSecretDek.organizationId, orgId))
      .limit(1);
    return row?.dekWrapped ?? null;
  },

  // Idempotent: returns the (possibly pre-existing) wrapped DEK for the
  // org. Safe to call from any write path before encrypting a value.
  async getOrCreateWrapped(orgId: OrgId): Promise<Buffer> {
    const existing = await this.getWrapped(orgId);
    if (existing) return existing;
    const wrapped = await wrapDek(generateDekRaw());
    const db = getDb();
    await db
      .insert(organizationSecretDek)
      .values({ organizationId: orgId, dekWrapped: wrapped })
      .onConflictDoNothing();
    const after = await this.getWrapped(orgId);
    if (!after) {
      throw new Error(
        `organization_secret_dek insert+read returned no row for org ${orgId}`,
      );
    }
    return after;
  },
};

export async function unwrapOrgDek(orgId: OrgId): Promise<CryptoKey> {
  const wrapped =
    await organizationSecretDekRepository.getOrCreateWrapped(orgId);
  return unwrapDek(wrapped);
}
