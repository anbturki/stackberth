// /mcp Streamable HTTP transport: auth rejection, authenticated protocol access,
// and origin-root OAuth discovery. Idempotent. Needs DATABASE_URL.

import {
  MCP_SCOPE_VALUES,
  MCP_SCOPES,
} from "@aliturki/stackberth-common/constants";
import { getDb } from "@aliturki/stackberth-db";
import { oauthAccessToken, user } from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";
import { MCP_SERVER_INFO } from "../src/services/mcp";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-transport-user";
const TOKEN = "smoke-mcp-transport-token";
const TOKROW = "smoke-mcp-transport-tokrow";
const EXPIRED_TOKEN = "smoke-mcp-transport-expired-token";
const EXPIRED_TOKROW = "smoke-mcp-transport-expired-tokrow";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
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
    })
    .onConflictDoNothing();
  await db
    .insert(oauthAccessToken)
    .values({
      id: TOKROW,
      accessToken: TOKEN,
      refreshToken: `${TOKEN}-refresh`,
      accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
      refreshTokenExpiresAt: new Date(now.getTime() + 86_400_000),
      clientId: null,
      userId: UID,
      scopes: MCP_SCOPES.read,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(oauthAccessToken)
    .values({
      id: EXPIRED_TOKROW,
      accessToken: EXPIRED_TOKEN,
      refreshToken: `${EXPIRED_TOKEN}-refresh`,
      accessTokenExpiresAt: new Date(now.getTime() - 3_600_000),
      refreshTokenExpiresAt: new Date(now.getTime() - 60_000),
      clientId: null,
      userId: UID,
      scopes: MCP_SCOPES.read,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

const MCP_HEADERS: Record<string, string> = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
};

function rpc(token: string | null, body: unknown): Promise<Response> {
  const headers = token
    ? { ...MCP_HEADERS, Authorization: `Bearer ${token}` }
    : MCP_HEADERS;
  return fetch(`${BASE}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function scopesOf(body: unknown): string[] {
  const s = (body as { scopes_supported?: unknown })?.scopes_supported;
  return Array.isArray(s) ? (s as string[]) : [];
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  const unauth = await rpc(null, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: {},
  });
  assert(unauth.status === 401, "unauthenticated /mcp is rejected (401)");
  assert(
    (unauth.headers.get("www-authenticate") ?? "").includes(
      "resource_metadata",
    ),
    "401 carries an RFC 9728 resource_metadata challenge",
  );

  const expired = await rpc(EXPIRED_TOKEN, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: {},
  });
  assert(
    expired.status === 401,
    "an expired access token is rejected (401), not just an absent one",
  );

  const initRes = await rpc(TOKEN, {
    jsonrpc: "2.0",
    id: 2,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "smoke", version: "0.0.1" },
    },
  });
  assert(initRes.status === 200, "authenticated initialize returns 200");
  const initBody = (await initRes.json()) as {
    result?: { serverInfo?: { name?: string } };
  };
  assert(
    initBody.result?.serverInfo?.name === MCP_SERVER_INFO.name,
    "initialize returns the stackberth serverInfo",
  );

  const listRes = await rpc(TOKEN, {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/list",
    params: {},
  });
  assert(listRes.status === 200, "authenticated tools/list is served (200)");
  const listBody = (await listRes.json()) as { jsonrpc?: string; id?: number };
  assert(
    listBody.jsonrpc === "2.0" && listBody.id === 3,
    "tools/list returns a well-formed JSON-RPC response to the authenticated caller",
  );

  const prm = await fetch(`${BASE}/.well-known/oauth-protected-resource`);
  assert(
    prm.status === 200,
    "protected-resource metadata served at origin root",
  );
  const prmScopes = scopesOf(await prm.json());
  assert(
    MCP_SCOPE_VALUES.every((s) => prmScopes.includes(s)),
    "protected-resource metadata advertises all three stackberth scopes",
  );

  const asm = await fetch(`${BASE}/.well-known/oauth-authorization-server`);
  assert(
    asm.status === 200,
    "authorization-server metadata served at origin root",
  );
  const asmScopes = scopesOf(await asm.json());
  assert(
    MCP_SCOPE_VALUES.every((s) => asmScopes.includes(s)),
    "authorization-server metadata advertises all three stackberth scopes",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-transport smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
}
process.exit(ok ? 0 : 1);
