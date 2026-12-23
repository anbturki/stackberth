// Issue a Better Auth session token for a platform admin, usable as
// `Authorization: Bearer <token>` against the console API. Local-dev only.
//
//   bun run --cwd apps/api scripts/issue-admin-token.ts [--email ...]
//
// The admin is password-less (Google/email-OTP), so there's no headless
// sign-in. We create a session row directly via Better Auth's internal
// adapter; the bearer plugin signs the raw session token itself, so it
// validates as a normal session. `activeOrganizationId` is set to the admin's
// platform org because the admin macro requires an active org (the session
// create hook only fills it from a request header, absent here).
//
// Prints ONLY the token on stdout so `TOKEN=$(bun ... )` works; logs go to
// stderr. Requires the platform admin to exist - run seed-platform.ts first.

import { auth } from "@aliturki/stackberth-auth";
import { resolveHostOrgId } from "@aliturki/stackberth-auth/org-resolution";
import {
  PLATFORM_ADMIN_ROLE,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { getDb } from "@aliturki/stackberth-db";
import { user as userTable } from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";
import { argValue } from "./lib/args";

const email = argValue("--email") ?? process.env.SEED_ADMIN_EMAIL;
if (!email) {
  console.error("FAIL: --email required (or SEED_ADMIN_EMAIL)");
  process.exit(1);
}

const db = getDb();
const [admin] = await db
  .select()
  .from(userTable)
  .where(eq(userTable.email, email))
  .limit(1);
if (!admin) {
  console.error(`FAIL: no user ${email}; run seed-platform.ts first`);
  process.exit(1);
}
if (admin.role !== PLATFORM_ADMIN_ROLE) {
  console.error(`FAIL: ${email} is not a platform admin (role=${admin.role})`);
  process.exit(1);
}

const orgId = await resolveHostOrgId(admin.id, PLATFORM_TENANT_ID);
if (!orgId) {
  console.error(
    `FAIL: ${email} has no platform org; run seed-platform.ts first`,
  );
  process.exit(1);
}

const ctx = await auth.$context;
const session = await ctx.internalAdapter.createSession(admin.id, false, {
  activeOrganizationId: orgId,
});
console.error(`[issue-admin-token] session for ${email} org=${orgId}`);
console.log(session.token);
process.exit(0);
