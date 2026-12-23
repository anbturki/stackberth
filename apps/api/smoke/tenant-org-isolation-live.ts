// Live integration smoke for host-scoped org resolution against the real DB.
// The pure smokes cover selectHostOrg's logic; this one exercises the seam they
// can't: the `member INNER JOIN organization` query in resolveHostOrgId -> a
// wrong join, a missing tenant filter, or a schema drift would pass typecheck
// and the pure smokes but leak another tenant's org here.
//
// Self-contained: builds a throwaway two-tenant fixture (one user with an org
// in each tenant), asserts isolation, then hard-deletes everything in a finally
// block. Idempotent - a unique run suffix keeps concurrent/re-runs from
// colliding. Requires DATABASE_URL (present in the api container); exits 78 if
// the DB is unreachable so the runner treats it as skip, not fail.

import {
  createPersonalOrg,
  resolveHostOrgId,
} from "@aliturki/stackberth-auth/org-resolution";
import { getDb, tenantsRepository } from "@aliturki/stackberth-db";
import {
  member,
  organization,
  tenant,
  user,
} from "@aliturki/stackberth-db/schema";
import { createId } from "@paralleldrive/cuid2";
import { eq, inArray } from "drizzle-orm";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

const RUN = createId().slice(0, 8);

async function makeTenant(label: string) {
  return tenantsRepository.create({
    slug: `smoke-iso-${label}-${RUN}`,
    displayName: `smoke-iso-${label}-${RUN}`,
    logoUrl: null,
    primaryColor: null,
    secondaryColor: null,
    customDomain: null,
    subdomain: null,
    hostClusterId: null,
    whiteLabel: false,
    allowSelfServeSignup: false,
  });
}

async function main() {
  const db = getDb();
  try {
    await db.execute("select 1");
  } catch {
    console.error("DATABASE_URL not reachable");
    process.exit(78);
  }

  const userId = createId();
  const tenantA = await makeTenant("a");
  const tenantB = await makeTenant("b");
  const tenantC = await makeTenant("c");
  const email = `smoke-iso-${RUN}@example.invalid`;

  try {
    await db.insert(user).values({
      id: userId,
      name: `smoke iso ${RUN}`,
      email,
      emailVerified: true,
      tenantId: tenantA.id,
    });

    const orgA = await createPersonalOrg({
      userId,
      name: "iso a",
      email,
      tenantId: tenantA.id,
    });
    const orgB = await createPersonalOrg({
      userId,
      name: "iso b",
      email,
      tenantId: tenantB.id,
    });

    console.log("[1] host A resolves the tenant-A org, never tenant-B's ...");
    const onA = await resolveHostOrgId(userId, tenantA.id);
    assert(onA === orgA, `host A must resolve orgA, got ${onA}`);
    assert(onA !== orgB, "host A must never leak orgB");

    console.log("[2] host B resolves the tenant-B org ...");
    assert(
      (await resolveHostOrgId(userId, tenantB.id)) === orgB,
      "host B must resolve orgB",
    );

    console.log("[3] a stale cross-tenant active org is ignored on host A ...");
    const healed = await resolveHostOrgId(userId, tenantA.id, orgB);
    assert(healed === orgA, `stale orgB pref must heal to orgA, got ${healed}`);

    console.log("[4] host with no membership -> null (no access) ...");
    assert(
      (await resolveHostOrgId(userId, tenantC.id)) === null,
      "tenant C has no membership -> null",
    );
    assert(
      (await resolveHostOrgId(userId, tenantC.id, orgA)) === null,
      "a preference cannot grant access to a tenant you're not in",
    );

    console.log("");
    console.log("OK - tenant-org-isolation-live smoke");
  } finally {
    const tenantIds = [tenantA.id, tenantB.id, tenantC.id];
    await db.delete(member).where(eq(member.userId, userId));
    await db
      .delete(organization)
      .where(inArray(organization.tenantId, tenantIds));
    await db.delete(user).where(eq(user.id, userId));
    await db.delete(tenant).where(inArray(tenant.id, tenantIds));
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
