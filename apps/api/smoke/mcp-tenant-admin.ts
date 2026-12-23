// MCP tenant admin tools + the admin double-gate: admin tools require
// BOTH the stackberth:admin scope AND the platform-admin role. This smoke proves
// each half independently -
//   - admin scope + admin role  -> allowed (full tenant CRUD)
//   - admin scope + NON-admin role -> refused (role gate)
//   - write scope + admin role  -> refused (scope gate; write is the tier below
//     admin, so this isolates the scope requirement)
// The happy path also asserts the curated tenant view drops the Cloudflare
// hostname / DNS-record resource ids. sync_tenant_domain + probe_tenant reach
// Cloudflare / the public internet, so their execution rides the live walk; the CRUD
// tools are DB-testable (the subdomain sync on create is fire-and-forget).
// Idempotent: seeds by stable id / slug prefix, cleans by cascade. Needs
// DATABASE_URL + STACKBERTH_CREDENTIALS_ENC_KEY (keyring provisioning on create).

import {
  MCP_SCOPES,
  PLATFORM_ADMIN_ROLE,
  PLATFORM_USER_ROLE,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import { oauthAccessToken, tenant, user } from "@aliturki/stackberth-db/schema";
import { eq, like } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const ADMIN_UID = "smoke-mcp-ta-admin-user";
const PLAIN_UID = "smoke-mcp-ta-plain-user";
const ADMIN_TOKEN = "smoke-mcp-ta-admin-token";
const WRITE_ADMIN_TOKEN = "smoke-mcp-ta-write-admin-token";
const ADMIN_SCOPE_PLAIN_TOKEN = "smoke-mcp-ta-admin-scope-plain-token";
const SLUG_PREFIX = "smoke-mcp-ta-tenant";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(tenant).where(like(tenant.slug, `${SLUG_PREFIX}%`));
  await db
    .delete(oauthAccessToken)
    .where(eq(oauthAccessToken.userId, ADMIN_UID));
  await db
    .delete(oauthAccessToken)
    .where(eq(oauthAccessToken.userId, PLAIN_UID));
  await db.delete(user).where(eq(user.id, ADMIN_UID));
  await db.delete(user).where(eq(user.id, PLAIN_UID));
}

async function seedUser(
  id: string,
  role: typeof PLATFORM_ADMIN_ROLE | typeof PLATFORM_USER_ROLE,
): Promise<void> {
  await db
    .insert(user)
    .values({
      id,
      name: id,
      email: `${id}@x.test`,
      emailVerified: true,
      role,
    })
    .onConflictDoNothing();
}

async function seedToken(
  id: string,
  token: string,
  userId: string,
  scopes: string,
  now: Date,
): Promise<void> {
  await db
    .insert(oauthAccessToken)
    .values({
      id,
      accessToken: token,
      refreshToken: `${token}-refresh`,
      accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
      refreshTokenExpiresAt: new Date(now.getTime() + 86_400_000),
      clientId: null,
      userId,
      scopes,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

async function seed(): Promise<void> {
  const now = new Date();
  await seedUser(ADMIN_UID, PLATFORM_ADMIN_ROLE);
  await seedUser(PLAIN_UID, PLATFORM_USER_ROLE);
  await seedToken(
    "smoke-mcp-ta-admin-tokrow",
    ADMIN_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.admin,
    now,
  );
  await seedToken(
    "smoke-mcp-ta-write-admin-tokrow",
    WRITE_ADMIN_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.write,
    now,
  );
  await seedToken(
    "smoke-mcp-ta-admin-scope-plain-tokrow",
    ADMIN_SCOPE_PLAIN_TOKEN,
    PLAIN_UID,
    MCP_SCOPES.admin,
    now,
  );
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function call<T>(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ data: T; isError: boolean }> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const body = (await res.json()) as {
    result?: { isError?: boolean; content?: Array<{ text?: string }> };
  };
  const text = body.result?.content?.[0]?.text ?? "{}";
  return {
    data: JSON.parse(text) as T,
    isError: body.result?.isError === true,
  };
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  const created = await call<{
    id: string;
    slug: string;
    displayName: string;
    cfHostnameId?: unknown;
    cfDnsRecordId?: unknown;
    url?: string;
  }>(ADMIN_TOKEN, "create_tenant", { displayName: "Smoke MCP TA Tenant" });
  assert(
    !created.isError && created.data.slug === SLUG_PREFIX,
    "admin scope + admin role: create_tenant creates a tenant",
  );
  assert(
    created.data.cfHostnameId === undefined &&
      created.data.cfDnsRecordId === undefined,
    "the tenant view drops the Cloudflare hostname / DNS-record resource ids",
  );
  assert(
    typeof created.data.url === "string" && created.data.url.length > 0,
    "the tenant view keeps the public url",
  );
  const tenantId = created.data.id;

  const fetched = await call<{ id: string }>(ADMIN_TOKEN, "get_tenant", {
    tenantId,
  });
  assert(
    !fetched.isError && fetched.data.id === tenantId,
    "get_tenant returns the tenant by id",
  );

  const renamed = await call<{ displayName: string }>(
    ADMIN_TOKEN,
    "update_tenant",
    { tenantId, displayName: "Smoke MCP TA Renamed" },
  );
  assert(
    !renamed.isError && renamed.data.displayName === "Smoke MCP TA Renamed",
    "update_tenant renames the tenant",
  );

  const listed = await call<{ tenants: Array<{ id: string }> }>(
    ADMIN_TOKEN,
    "list_tenants",
    {},
  );
  assert(
    listed.data.tenants.some((t) => t.id === tenantId),
    "list_tenants includes the tenant (cross-tenant admin view)",
  );

  const deleted = await call<{ deleted: boolean }>(
    ADMIN_TOKEN,
    "delete_tenant",
    { tenantId },
  );
  assert(
    !deleted.isError && deleted.data.deleted === true,
    "delete_tenant soft-deletes the tenant",
  );

  const roleGated = await call<{ error?: string }>(
    ADMIN_SCOPE_PLAIN_TOKEN,
    "create_tenant",
    { displayName: "Smoke MCP TA RoleGate" },
  );
  assert(
    roleGated.isError,
    "admin scope + NON-admin role: create_tenant refused (role gate)",
  );

  const scopeGated = await call<{ error?: string }>(
    WRITE_ADMIN_TOKEN,
    "create_tenant",
    { displayName: "Smoke MCP TA ScopeGate" },
  );
  assert(
    scopeGated.isError,
    "write scope + admin role: create_tenant refused (scope gate)",
  );

  const listGated = await call<{ error?: string }>(
    WRITE_ADMIN_TOKEN,
    "list_tenants",
    {},
  );
  assert(
    listGated.isError,
    "write scope + admin role: even list_tenants is refused (admin is not implied by write)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-tenant-admin smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
