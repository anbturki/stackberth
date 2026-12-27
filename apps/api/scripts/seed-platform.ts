// Seed the platform tenant + a platform-admin user.
//
//   bun run --cwd apps/api scripts/seed-platform.ts \
//     --email admin@example.com [--name 'Platform Admin'] \
//     [--custom-domain dev.example.com]
//
// Idempotent: upserts the stackberth tenant (slug + customDomain), creates the
// admin user row (password-less: sign-in is Google/email-OTP) if missing, and
// force-sets role=admin + tenantId. Re-runnable unattended in CI/migration jobs.
//
// Defaults: email falls back to SEED_ADMIN_EMAIL so this can run unattended.

import { auth } from "@stackberth/auth";
import {
  createPersonalOrg,
  resolveHostOrgId,
} from "@stackberth/auth/org-resolution";
import {
  getDb,
  tenantKeyringRepository,
  tenantsRepository,
} from "@stackberth/db";
import { user as userTable } from "@stackberth/db/schema";
import { eq } from "drizzle-orm";
import { config } from "stackberth-common/config";
import {
  PLATFORM_ADMIN_ROLE,
  PLATFORM_BRAND_NAME,
  PLATFORM_TENANT_ID,
  PLATFORM_TENANT_SLUG,
} from "stackberth-common/constants";

type Args = {
  email: string;
  name: string;
  customDomain: string | null;
};

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const email = get("--email") ?? process.env.SEED_ADMIN_EMAIL;
  const name = get("--name") ?? process.env.SEED_ADMIN_NAME ?? "Platform Admin";
  const customDomain =
    get("--custom-domain") ?? process.env.SEED_TENANT_CUSTOM_DOMAIN ?? null;
  if (!email) {
    console.error("FAIL: --email required (or SEED_ADMIN_EMAIL)");
    process.exit(1);
  }
  return { email, name, customDomain };
}

// The platform tenant lives at the fixed PLATFORM_TENANT_ID (isPlatformTenant
// keys off it). This seed OWNS its existence: it creates the row if missing,
// otherwise aligns its identity (slug/displayName/customDomain) to the settings.
// Keeping the seed as the source of truth (not a data migration) means a
// schema-only migration baseline stays sufficient.
async function ensurePlatformTenant(customDomain: string | null) {
  const displayName = config.STACKBERTH_PLATFORM_NAME ?? PLATFORM_BRAND_NAME;
  const existing = await tenantsRepository.getById(PLATFORM_TENANT_ID);
  if (!existing) {
    await tenantsRepository.create({
      id: PLATFORM_TENANT_ID,
      slug: PLATFORM_TENANT_SLUG,
      displayName,
      ...(customDomain ? { customDomain } : {}),
    });
    console.log(`[seed] platform tenant: created ${PLATFORM_TENANT_ID}`);
    return PLATFORM_TENANT_ID;
  }
  const patch: {
    slug?: string;
    displayName?: string;
    customDomain?: string;
  } = {};
  if (existing.slug !== PLATFORM_TENANT_SLUG) patch.slug = PLATFORM_TENANT_SLUG;
  if (existing.displayName !== displayName) patch.displayName = displayName;
  if (customDomain && existing.customDomain !== customDomain)
    patch.customDomain = customDomain;
  if (Object.keys(patch).length > 0) {
    await tenantsRepository.update(PLATFORM_TENANT_ID, patch);
    console.log(
      `[seed] platform tenant: aligned ${Object.keys(patch).join(", ")}`,
    );
  } else {
    console.log("[seed] platform tenant: already aligned");
  }
  return existing.id;
}

async function findUser(email: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(userTable)
    .where(eq(userTable.email, email))
    .limit(1);
  return row ?? null;
}

async function main() {
  const args = parseArgs();
  console.log(`[seed] email=${args.email} name=${args.name}`);

  const tenantId = await ensurePlatformTenant(args.customDomain);

  // Provision the tenant's keyring root (envelope-crypto DEK). Idempotent.
  await tenantKeyringRepository.getOrCreate(tenantId);
  console.log("[seed] platform tenant: keyring ensured");

  let userRow = await findUser(args.email);
  if (!userRow) {
    // Password-less: the admin signs in via Google or email OTP, so we create
    // the user row directly (no credential account). emailVerified=true since
    // the platform vouches for this address. Google/OTP link to this row by
    // email on first sign-in. tenantId is required (user table NOT NULL).
    const ctx = await auth.$context;
    await ctx.internalAdapter.createUser({
      email: args.email,
      name: args.name,
      emailVerified: true,
      role: PLATFORM_ADMIN_ROLE,
      tenantId,
    });
    userRow = await findUser(args.email);
    if (!userRow) {
      console.error("FAIL: createUser succeeded but user row not found");
      process.exit(1);
    }
    console.log(`[seed] user created: ${userRow.id}`);
  } else {
    console.log(`[seed] user exists: ${userRow.id}`);
  }

  const needsRoleFix =
    userRow.role !== PLATFORM_ADMIN_ROLE || userRow.tenantId !== tenantId;
  if (needsRoleFix) {
    const db = getDb();
    await db
      .update(userTable)
      .set({ role: PLATFORM_ADMIN_ROLE, tenantId })
      .where(eq(userTable.id, userRow.id));
    console.log(`[seed] user.role=admin + tenantId set`);
  } else {
    console.log("[seed] user already admin in platform tenant");
  }

  // The admin needs a platform-tenant org + owner membership: workspace routes
  // and the admin plugin scope by an org resolved on the host tenant, and the
  // platform tenant is not self-serve (no lazy provisioning on login). Create
  // it deterministically here. Idempotent.
  const existingOrg = await resolveHostOrgId(userRow.id, tenantId);
  if (existingOrg) {
    console.log(`[seed] admin platform org exists: ${existingOrg}`);
  } else {
    const orgId = await createPersonalOrg({
      userId: userRow.id,
      name: userRow.name,
      email: userRow.email,
      tenantId,
    });
    console.log(`[seed] admin platform org created: ${orgId}`);
  }

  console.log("[seed] done.");
  process.exit(0);
}

main().catch((err) => {
  console.error("[seed] failed", err);
  process.exit(1);
});
