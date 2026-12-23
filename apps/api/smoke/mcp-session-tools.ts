// MCP native session tools: list_workspaces + select_workspace over the
// live transport. Seeds a user in two orgs (and a third org they are NOT in) to
// prove membership scoping, then walks list -> select -> whoami-reflects-it, the
// non-member rejection, and that a read-only token can still navigate.
// Idempotent. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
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

const UID = "smoke-mcp-session-user";
const OA = "smoke-mcp-session-org-a";
const OB = "smoke-mcp-session-org-b";
const OUT = "smoke-mcp-session-org-out";
const TOKEN = "smoke-mcp-session-token";
const READ_TOKEN = "smoke-mcp-session-read-token";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
  await db
    .delete(mcpWorkspaceSelection)
    .where(eq(mcpWorkspaceSelection.userId, UID));
  await db.delete(member).where(eq(member.userId, UID));
  for (const id of [OA, OB, OUT]) {
    await db.delete(organization).where(eq(organization.id, id));
  }
  await db.delete(user).where(eq(user.id, UID));
}

async function seed(): Promise<void> {
  const now = new Date();
  await db
    .insert(user)
    .values({
      id: UID,
      name: UID,
      email: `${UID}@example.test`,
      emailVerified: true,
      role: "user",
    })
    .onConflictDoNothing();
  await db
    .insert(organization)
    .values([
      {
        id: OA,
        name: "Alpha Org",
        slug: OA,
        tenantId: PLATFORM_TENANT_ID,
        createdAt: now,
      },
      {
        id: OB,
        name: "Beta Org",
        slug: OB,
        tenantId: PLATFORM_TENANT_ID,
        createdAt: now,
      },
      {
        id: OUT,
        name: "Outside Org",
        slug: OUT,
        tenantId: PLATFORM_TENANT_ID,
        createdAt: now,
      },
    ])
    .onConflictDoNothing();
  await db
    .insert(member)
    .values([
      {
        id: `${UID}-${OA}`,
        userId: UID,
        organizationId: OA,
        role: "member",
        createdAt: now,
      },
      {
        id: `${UID}-${OB}`,
        userId: UID,
        organizationId: OB,
        role: "member",
        createdAt: now,
      },
    ])
    .onConflictDoNothing();
  await db
    .insert(oauthAccessToken)
    .values([
      {
        id: "smoke-mcp-session-tokrow",
        accessToken: TOKEN,
        refreshToken: `${TOKEN}-refresh`,
        accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
        refreshTokenExpiresAt: new Date(now.getTime() + 86_400_000),
        clientId: null,
        userId: UID,
        scopes: [MCP_SCOPES.read, MCP_SCOPES.write].join(" "),
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "smoke-mcp-session-read-tokrow",
        accessToken: READ_TOKEN,
        refreshToken: `${READ_TOKEN}-refresh`,
        accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
        refreshTokenExpiresAt: new Date(now.getTime() + 86_400_000),
        clientId: null,
        userId: UID,
        scopes: MCP_SCOPES.read,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .onConflictDoNothing();
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function call(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError?: boolean; text: string }> {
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
  return {
    isError: body.result?.isError,
    text: body.result?.content?.[0]?.text ?? "{}",
  };
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  const list = JSON.parse((await call(TOKEN, "list_workspaces", {})).text) as {
    workspaces: Array<{ organizationId: string; active: boolean }>;
  };
  const ids = list.workspaces.map((w) => w.organizationId).sort();
  assert(
    ids.length === 2 && ids[0] === OA && ids[1] === OB,
    "list_workspaces returns exactly the caller's two orgs, not the one they aren't in",
  );
  assert(
    list.workspaces.every((w) => !w.active),
    "no workspace is active before selection",
  );

  const sel = await call(TOKEN, "select_workspace", { organizationId: OB });
  assert(!sel.isError, "select_workspace on a member org succeeds");

  const who = JSON.parse((await call(TOKEN, "whoami", {})).text) as {
    workspace?: { organizationId?: string } | null;
  };
  assert(
    who.workspace?.organizationId === OB,
    "whoami reflects the newly selected workspace (cross-tool state)",
  );

  const bad = await call(TOKEN, "select_workspace", { organizationId: OUT });
  assert(
    bad.isError === true,
    "select_workspace on a non-member org is rejected (isError), no cross-org leak",
  );

  const readSel = await call(READ_TOKEN, "select_workspace", {
    organizationId: OA,
  });
  assert(
    !readSel.isError,
    "a read-only token can still navigate workspaces (select is read-scoped)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-session-tools smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
}
process.exit(ok ? 0 : 1);
