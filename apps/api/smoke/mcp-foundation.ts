// End-to-end MCP handshake: discovery -> DCR -> auth-gated transport -> whoami.
// Seeds a post-login token directly (the interactive PKCE leg needs a browser).
// Idempotent. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
  PLATFORM_USER_ROLE,
} from "@aliturki/stackberth-common/constants";
import { getDb } from "@aliturki/stackberth-db";
import {
  mcpWorkspaceSelection,
  member,
  oauthAccessToken,
  oauthApplication,
  organization,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";
import { MCP_SERVER_INFO } from "../src/services/mcp";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-foundation-user";
const OID = "smoke-mcp-foundation-org";
const TOKROW = "smoke-mcp-foundation-tokrow";
const TOKEN = "smoke-mcp-foundation-token";
const CLIENT_NAME = "smoke-mcp-foundation-client";

const db = getDb();

async function cleanup(): Promise<void> {
  await db
    .delete(oauthApplication)
    .where(eq(oauthApplication.name, CLIENT_NAME));
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
  await db
    .delete(mcpWorkspaceSelection)
    .where(eq(mcpWorkspaceSelection.userId, UID));
  await db.delete(member).where(eq(member.userId, UID));
  await db.delete(organization).where(eq(organization.id, OID));
  await db.delete(user).where(eq(user.id, UID));
}

async function seedPostLoginToken(): Promise<void> {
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
      name: "Foundation Org",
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
  await db
    .insert(mcpWorkspaceSelection)
    .values({ userId: UID, organizationId: OID, updatedAt: now })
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
      scopes: [MCP_SCOPES.read, MCP_SCOPES.write].join(" "),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok: ${msg}`);
}

function rpc(token: string | null, body: unknown): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(`${BASE}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

async function main(): Promise<void> {
  await cleanup();
  await seedPostLoginToken();

  console.log("[1/6] discovery: authorization-server metadata");
  const asm = await fetch(`${BASE}/.well-known/oauth-authorization-server`);
  assert(asm.status === 200, "authorization-server metadata is served");
  const meta = (await asm.json()) as {
    authorization_endpoint?: string;
    token_endpoint?: string;
    registration_endpoint?: string;
    response_types_supported?: string[];
    code_challenge_methods_supported?: string[];
  };
  assert(
    [
      meta.authorization_endpoint,
      meta.token_endpoint,
      meta.registration_endpoint,
    ].every((e) => typeof e === "string" && e.includes("/api/auth/mcp/")),
    "advertises authorize + token + registration endpoints under /api/auth/mcp",
  );
  assert(
    (meta.response_types_supported ?? []).includes("code") &&
      (meta.code_challenge_methods_supported ?? []).includes("S256"),
    "advertises the authorization-code + PKCE (S256) handshake",
  );

  console.log("[2/6] discovery: protected-resource metadata (audience)");
  const prm = await fetch(`${BASE}/.well-known/oauth-protected-resource`);
  assert(prm.status === 200, "protected-resource metadata is served");
  const resource = (await prm.json()) as {
    resource?: string;
    authorization_servers?: string[];
  };
  assert(
    (resource.resource ?? "").endsWith("/mcp"),
    "token audience is bound to the canonical /mcp resource URI",
  );
  assert(
    (resource.authorization_servers ?? []).length > 0,
    "names an authorization server for the resource",
  );

  console.log("[3/6] dynamic client registration (RFC 7591)");
  const dcr = await fetch(`${BASE}/api/auth/mcp/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: ["http://localhost/callback"],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: [MCP_SCOPES.read, MCP_SCOPES.write, MCP_SCOPES.admin].join(" "),
    }),
  });
  assert(dcr.status === 201, "a clean client self-registers (201)");
  const client = (await dcr.json()) as { client_id?: string; scope?: string };
  assert(
    typeof client.client_id === "string" && client.client_id.length > 0,
    "registration issues a client_id",
  );
  assert(
    (client.scope ?? "").includes(MCP_SCOPES.read),
    "registration echoes the requested stackberth scopes",
  );

  console.log("[4/6] audience enforcement: unauthenticated /mcp is refused");
  const unauth = await rpc(null, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: {},
  });
  assert(unauth.status === 401, "unauthenticated /mcp is rejected (401)");
  assert(
    (unauth.headers.get("www-authenticate") ?? "").includes(
      "oauth-protected-resource",
    ),
    "401 points the client at the protected-resource metadata",
  );

  console.log("[5/6] post-login token reaches the transport");
  const init = await rpc(TOKEN, {
    jsonrpc: "2.0",
    id: 2,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "foundation-smoke", version: "0.0.1" },
    },
  });
  assert(init.status === 200, "authenticated initialize returns 200");
  const initBody = (await init.json()) as {
    result?: { serverInfo?: { name?: string } };
  };
  assert(
    initBody.result?.serverInfo?.name === MCP_SERVER_INFO.name,
    "the transport identifies as stackberth",
  );

  console.log("[6/6] token -> identity + workspace isolation (whoami)");
  const call = await rpc(TOKEN, {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "whoami", arguments: {} },
  });
  assert(call.status === 200, "whoami tool call returns 200");
  const callBody = (await call.json()) as {
    result?: { content?: Array<{ text?: string }> };
  };
  const who = JSON.parse(callBody.result?.content?.[0]?.text ?? "{}") as {
    userId?: string;
    email?: string;
    capabilities?: { read?: boolean; write?: boolean; admin?: boolean };
    workspace?: { organizationId?: string } | null;
  };
  assert(
    who.userId === UID && who.email === `${UID}@example.test`,
    "whoami resolves the token back to its own identity",
  );
  assert(
    who.capabilities?.read === true &&
      who.capabilities?.write === true &&
      who.capabilities?.admin === false,
    "the write-scoped token gets read+write, never admin",
  );
  assert(
    who.workspace?.organizationId === OID,
    "whoami resolves the active workspace the token is scoped to",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-foundation smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
}
process.exit(ok ? 0 : 1);
