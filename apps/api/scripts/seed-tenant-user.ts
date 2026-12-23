// Seed a non-admin user + personal org in a given tenant. Local-dev fixture for
// the e2e harness: the managed-service flow is org-scoped, and the deploy-target
// resolver maps an org to its tenant's active host cluster, so the e2e needs a
// user/org living in the same tenant as the Lima host cluster.
//
//   bun run --cwd apps/api scripts/seed-tenant-user.ts \
//     --tenant-id <id> --email user@lima.local [--name 'Lima User']
//
// Idempotent: creates the user (password-less) if missing, force-sets its
// tenantId, and ensures a personal org in that tenant. Prints the org id on
// stdout; logs to stderr.

import { auth } from "@aliturki/stackberth-auth";
import {
  createPersonalOrg,
  resolveHostOrgId,
} from "@aliturki/stackberth-auth/org-resolution";
import { getDb, tenantsRepository } from "@aliturki/stackberth-db";
import { user as userTable } from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";
import { argValue } from "./lib/args";

const tenantId = argValue("--tenant-id");
const email = argValue("--email") ?? process.env.SEED_TENANT_USER_EMAIL;
const name = argValue("--name") ?? "Lima User";
if (!tenantId) {
  console.error("FAIL: --tenant-id required");
  process.exit(1);
}
if (!email) {
  console.error("FAIL: --email required (or SEED_TENANT_USER_EMAIL)");
  process.exit(1);
}

const tenant = await tenantsRepository.getById(tenantId);
if (!tenant) {
  console.error(`FAIL: no tenant ${tenantId}`);
  process.exit(1);
}

const db = getDb();
async function findUser() {
  const [row] = await db
    .select()
    .from(userTable)
    .where(eq(userTable.email, email as string))
    .limit(1);
  return row ?? null;
}

let userRow = await findUser();
if (!userRow) {
  const ctx = await auth.$context;
  await ctx.internalAdapter.createUser({
    email,
    name,
    emailVerified: true,
    tenantId,
  });
  userRow = await findUser();
  if (!userRow) {
    console.error("FAIL: createUser succeeded but user row not found");
    process.exit(1);
  }
  console.error(`[seed-tenant-user] user created: ${userRow.id}`);
} else {
  // Existing user: only ensure a workload org in this tenant; never relocate
  // their home tenant. A single operator account is the platform admin (home =
  // platform tenant) AND owns a workload org in a non-platform tenant - moving
  // the home tenant here would demote the admin off the platform. Deliberate
  // relocation is move-user-tenant.ts's job, not this seed's.
  console.error(`[seed-tenant-user] user exists: ${userRow.id}`);
}

let orgId = await resolveHostOrgId(userRow.id, tenantId);
if (orgId) {
  console.error(`[seed-tenant-user] org exists: ${orgId}`);
} else {
  orgId = await createPersonalOrg({
    userId: userRow.id,
    name: userRow.name,
    email: userRow.email,
    tenantId,
  });
  console.error(`[seed-tenant-user] org created: ${orgId}`);
}

console.log(orgId);
process.exit(0);
