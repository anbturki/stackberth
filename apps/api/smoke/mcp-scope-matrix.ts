// MCP scope enforcement matrix: drives the REAL tool handlers through the
// read < write < admin lattice, proving the guard blocks (not just that
// capabilities() computes the tiers - mcp-whoami covers that introspection). One
// representative tool per tier - list_projects (R), create_project (W),
// list_tenants (A) - crossed with four tokens:
//   read   -> R allow,  W refuse, A refuse
//   write  -> W allow,           A refuse (write does not imply admin)
//   admin  -> A allow            (admin role + admin scope: full lattice)
//   admin-scope + NON-admin role -> R/W allow (implied), A refuse (role gate)
// The last row proves the admin gate is admin-specific: an admin-scoped token
// still reaches read/write tools; only the admin tier needs the platform role.
// Idempotent: seeds by stable id, wipes the smoke org's projects each run. Needs
// DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_ADMIN_ROLE,
  PLATFORM_TENANT_ID,
  PLATFORM_USER_ROLE,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  mcpWorkspaceSelection,
  member,
  oauthAccessToken,
  organization,
  project,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const ADMIN_UID = "smoke-mcp-scope-admin-user";
const PLAIN_UID = "smoke-mcp-scope-plain-user";
const OA = "smoke-mcp-scope-org";
const READ_TOKEN = "smoke-mcp-scope-read-token";
const WRITE_TOKEN = "smoke-mcp-scope-write-token";
const ADMIN_TOKEN = "smoke-mcp-scope-admin-token";
const ADMIN_SCOPE_PLAIN_TOKEN = "smoke-mcp-scope-admin-scope-plain-token";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(project).where(eq(project.organizationId, OA));
  for (const uid of [ADMIN_UID, PLAIN_UID]) {
    await db
      .delete(mcpWorkspaceSelection)
      .where(eq(mcpWorkspaceSelection.userId, uid));
    await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, uid));
    await db.delete(member).where(eq(member.userId, uid));
    await db.delete(user).where(eq(user.id, uid));
  }
  await db.delete(organization).where(eq(organization.id, OA));
}

async function seedUser(
  id: string,
  role: typeof PLATFORM_ADMIN_ROLE | typeof PLATFORM_USER_ROLE,
  now: Date,
): Promise<void> {
  await db
    .insert(user)
    .values({ id, name: id, email: `${id}@x.test`, emailVerified: true, role })
    .onConflictDoNothing();
  await db
    .insert(member)
    .values({
      id: `${id}-${OA}`,
      userId: id,
      organizationId: OA,
      role: "member",
      createdAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(mcpWorkspaceSelection)
    .values({ userId: id, organizationId: OA })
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
  await db
    .insert(organization)
    .values({
      id: OA,
      name: OA,
      slug: OA,
      tenantId: PLATFORM_TENANT_ID,
      createdAt: now,
    })
    .onConflictDoNothing();
  await seedUser(ADMIN_UID, PLATFORM_ADMIN_ROLE, now);
  await seedUser(PLAIN_UID, PLATFORM_USER_ROLE, now);
  await seedToken(
    "smoke-mcp-scope-read-tokrow",
    READ_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.read,
    now,
  );
  await seedToken(
    "smoke-mcp-scope-write-tokrow",
    WRITE_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.write,
    now,
  );
  await seedToken(
    "smoke-mcp-scope-admin-tokrow",
    ADMIN_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.admin,
    now,
  );
  await seedToken(
    "smoke-mcp-scope-admin-scope-plain-tokrow",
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

async function call(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean }> {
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
  const body = (await res.json()) as { result?: { isError?: boolean } };
  return { isError: body.result?.isError === true };
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  assert(
    !(await call(READ_TOKEN, "list_projects", {})).isError,
    "read token: list_projects (R) allowed",
  );
  assert(
    (
      await call(READ_TOKEN, "create_project", {
        displayName: "Scope Read Deny",
      })
    ).isError,
    "read token: create_project (W) refused at the scope gate",
  );
  assert(
    (await call(READ_TOKEN, "list_tenants", {})).isError,
    "read token: list_tenants (A) refused at the scope gate",
  );

  assert(
    !(
      await call(WRITE_TOKEN, "create_project", {
        displayName: "Scope Write Ok",
      })
    ).isError,
    "write token: create_project (W) allowed",
  );
  assert(
    (await call(WRITE_TOKEN, "list_tenants", {})).isError,
    "write token: list_tenants (A) refused - write does not imply admin",
  );

  assert(
    !(await call(ADMIN_TOKEN, "list_tenants", {})).isError,
    "admin token (admin role): list_tenants (A) allowed - full lattice",
  );

  assert(
    (await call(ADMIN_SCOPE_PLAIN_TOKEN, "list_tenants", {})).isError,
    "admin scope + NON-admin role: list_tenants (A) refused at the role gate",
  );
  assert(
    !(await call(ADMIN_SCOPE_PLAIN_TOKEN, "list_projects", {})).isError,
    "admin scope + NON-admin role: list_projects (R) still allowed - the role gate is admin-specific, not a blanket block",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-scope-matrix smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
