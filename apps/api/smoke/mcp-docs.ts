// MCP docs resources + search_docs: a read token lists the docs://
// resource template, reads a bundled doc's markdown, and full-text searches the
// corpus. Docs are global (not workspace-scoped), so no selection is needed -
// only a valid read token. Idempotent. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  member,
  oauthAccessToken,
  organization,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-docs-user";
const OA = "smoke-mcp-docs-org";
const TOKEN = "smoke-mcp-docs-token";
const DOC_ID = "getting-started";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
  await db.delete(member).where(eq(member.userId, UID));
  await db.delete(organization).where(eq(organization.id, OA));
  await db.delete(user).where(eq(user.id, UID));
}

async function seed(): Promise<void> {
  const now = new Date();
  await db
    .insert(user)
    .values({
      id: UID,
      name: UID,
      email: `${UID}@x.test`,
      emailVerified: true,
      role: "user",
    })
    .onConflictDoNothing();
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
  await db
    .insert(member)
    .values({
      id: `${UID}-${OA}`,
      userId: UID,
      organizationId: OA,
      role: "member",
      createdAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(oauthAccessToken)
    .values({
      id: "smoke-mcp-docs-tokrow",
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
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function rpc(
  method: string,
  params: Record<string, unknown>,
): Promise<{
  result?: {
    resources?: Array<{ uri: string; name: string }>;
    contents?: Array<{ uri: string; text?: string; mimeType?: string }>;
    content?: Array<{ text?: string }>;
  };
}> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return res.json();
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  const list = await rpc("resources/list", {});
  const uris = (list.result?.resources ?? []).map((r) => r.uri);
  assert(
    uris.includes(`docs://${DOC_ID}`),
    "resources/list enumerates the bundled doc",
  );

  const read = await rpc("resources/read", { uri: `docs://${DOC_ID}` });
  const doc = read.result?.contents?.[0];
  assert(
    doc?.mimeType === "text/markdown" &&
      (doc?.text ?? "").includes("Getting started"),
    "resources/read returns the doc markdown",
  );

  const search = await rpc("tools/call", {
    name: "search_docs",
    arguments: { query: "select_workspace" },
  });
  const parsed = JSON.parse(search.result?.content?.[0]?.text ?? "{}") as {
    results: Array<{ id: string; snippet: string }>;
  };
  assert(
    parsed.results.some((r) => r.id === DOC_ID && r.snippet.length > 0),
    "search_docs finds the doc by content with a snippet",
  );

  const miss = await rpc("tools/call", {
    name: "search_docs",
    arguments: { query: "zzz-no-such-term-zzz" },
  });
  const missParsed = JSON.parse(miss.result?.content?.[0]?.text ?? "{}") as {
    results: unknown[];
  };
  assert(
    missParsed.results.length === 0,
    "search_docs returns no results for an absent term",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-docs smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
