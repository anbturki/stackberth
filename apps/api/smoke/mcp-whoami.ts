// Scope->role capability gate + whoami tool: tier implication, admin double-gate,
// and no-workspace state. Idempotent. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_ADMIN_ROLE,
  PLATFORM_TENANT_ID,
  PLATFORM_USER_ROLE,
} from "@aliturki/stackberth-common/constants";
import { getDb } from "@aliturki/stackberth-db";
import {
  mcpWorkspaceSelection,
  member,
  oauthAccessToken,
  organization,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";
const UID = "smoke-mcp-whoami-user";
const OID = "smoke-mcp-whoami-org";
const TOKROW = "smoke-mcp-whoami-tokrow";
const TOKEN = "smoke-mcp-whoami-token";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
  await db
    .delete(mcpWorkspaceSelection)
    .where(eq(mcpWorkspaceSelection.userId, UID));
  await db.delete(member).where(eq(member.userId, UID));
  await db.delete(organization).where(eq(organization.id, OID));
  await db.delete(user).where(eq(user.id, UID));
}

async function baseFixture(): Promise<void> {
  const now = new Date();
  await db
    .insert(user)
    .values({
      id: UID,
      name: UID,
      email: `${UID}@example.test`,
      emailVerified: true,
      role: PLATFORM_USER_ROLE,
    })
    .onConflictDoNothing();
  await db
    .insert(organization)
    .values({
      id: OID,
      name: "Whoami Org",
      slug: OID,
      tenantId: PLATFORM_TENANT_ID,
      createdAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(member)
    .values({
      id: `${UID}-${OID}`,
      userId: UID,
      organizationId: OID,
      role: "member",
      createdAt: now,
    })
    .onConflictDoNothing();
}

async function setRole(role: string): Promise<void> {
  await db.update(user).set({ role }).where(eq(user.id, UID));
}

async function setWorkspace(selected: boolean): Promise<void> {
  await db
    .delete(mcpWorkspaceSelection)
    .where(eq(mcpWorkspaceSelection.userId, UID));
  if (selected) {
    await db
      .insert(mcpWorkspaceSelection)
      .values({ userId: UID, organizationId: OID, updatedAt: new Date() });
  }
}

async function setToken(scopes: string): Promise<void> {
  const now = new Date();
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
  await db.insert(oauthAccessToken).values({
    id: TOKROW,
    accessToken: TOKEN,
    refreshToken: `${TOKEN}-refresh`,
    accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
    refreshTokenExpiresAt: new Date(now.getTime() + 86_400_000),
    clientId: null,
    userId: UID,
    scopes,
    createdAt: now,
    updatedAt: now,
  });
}

type Whoami = {
  capabilities?: { read?: boolean; write?: boolean; admin?: boolean };
  workspaceSelected?: boolean;
  workspace?: { slug?: string } | null;
  scopes?: string[];
};

async function whoami(): Promise<Whoami> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "whoami", arguments: {} },
    }),
  });
  const body = (await res.json()) as {
    result?: { content?: Array<{ text?: string }> };
  };
  const text = body.result?.content?.[0]?.text ?? "{}";
  return JSON.parse(text) as Whoami;
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function main(): Promise<void> {
  await cleanup();
  await baseFixture();
  await setWorkspace(true);

  await setRole(PLATFORM_USER_ROLE);
  await setToken(MCP_SCOPES.read);
  const read = await whoami();
  assert(
    read.capabilities?.read === true &&
      read.capabilities?.write === false &&
      read.capabilities?.admin === false,
    "read scope grants read only",
  );
  assert(read.workspace?.slug === OID, "whoami resolves the active workspace");

  await setToken(MCP_SCOPES.write);
  const write = await whoami();
  assert(
    write.capabilities?.read === true &&
      write.capabilities?.write === true &&
      write.capabilities?.admin === false,
    "write scope implies read (tier), not admin",
  );

  await setToken(MCP_SCOPES.admin);
  const adminScopeNonAdmin = await whoami();
  assert(
    adminScopeNonAdmin.capabilities?.admin === false,
    "admin scope WITHOUT the platform-admin role does not grant admin (double-gate)",
  );

  await setRole(PLATFORM_ADMIN_ROLE);
  const adminScopeAdmin = await whoami();
  assert(
    adminScopeAdmin.capabilities?.admin === true &&
      adminScopeAdmin.capabilities?.write === true,
    "admin scope AND the platform-admin role grants admin",
  );

  await setRole(PLATFORM_USER_ROLE);
  await setWorkspace(false);
  await setToken(MCP_SCOPES.read);
  const noWorkspace = await whoami();
  assert(
    noWorkspace.workspaceSelected === false && noWorkspace.workspace === null,
    "no workspace selected reports workspaceSelected=false",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-whoami smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
}
process.exit(ok ? 0 : 1);
