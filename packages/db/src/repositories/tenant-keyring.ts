// Per-tenant keyring: the wrapped root key plus its purpose-derived subkeys.
// The root is generated at tenant creation (getOrCreate is also called as a
// backfill/idempotent guard). Subkeys (registry signing today) are derived on
// demand and never stored. The root is unwrapped only inside this process.

import { eq } from "drizzle-orm";
import { getDb } from "../client";
import { generateDekRaw, unwrapDekRaw, wrapDek } from "../envelope";
import {
  deriveRegistrySigningKeypair,
  type RegistrySigningKeypair,
} from "../keyring";
import { tenantKeyring } from "../schema/tenant-keyring";

async function getRow(tenantId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(tenantKeyring)
    .where(eq(tenantKeyring.tenantId, tenantId))
    .limit(1);
  return row ?? null;
}

// Idempotent provision-or-fetch of the tenant's keyring root. The platform
// tenant is inserted by a migration (which can't run envelope crypto), so
// its keyring only exists once app code provisions it - every consumer must go
// through here, never a bare read, or a never-seeded tenant is fatal.
async function getOrCreateRow(tenantId: string) {
  const existing = await getRow(tenantId);
  if (existing) return existing;
  const rootKeyWrapped = await wrapDek(generateDekRaw());
  const db = getDb();
  await db
    .insert(tenantKeyring)
    .values({ tenantId, rootKeyWrapped })
    .onConflictDoNothing();
  const after = await getRow(tenantId);
  if (!after) {
    throw new Error(
      `tenant_keyring insert+read returned no row for ${tenantId}`,
    );
  }
  return after;
}

export const tenantKeyringRepository = {
  // Idempotent: returns the (possibly pre-existing) row for the tenant.
  // Called at tenant creation and as a backfill for older tenants.
  getOrCreate: getOrCreateRow,

  async registrySigningKeypair(
    tenantId: string,
  ): Promise<RegistrySigningKeypair> {
    const row = await getOrCreateRow(tenantId);
    const rootRaw = await unwrapDekRaw(row.rootKeyWrapped);
    return deriveRegistrySigningKeypair(
      rootRaw,
      tenantId,
      row.registrySigningVersion,
    );
  },
};
