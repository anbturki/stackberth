// OAuth consent for MCP clients, against a running api: a client can never skip
// the consent page or exchange a code the user has not approved. Needs
// DATABASE_URL and BETTER_AUTH_SECRET.

import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  COOKIE_PREFIX,
  MCP_CONSENT_PATH,
  MCP_SCOPES,
} from "@aliturki/stackberth-common/constants";
import { getDb } from "@aliturki/stackberth-db";
import {
  oauthApplication,
  session,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";
const ORIGIN = process.env.STACKBERTH_PUBLIC_ORIGIN ?? BASE;
const SECRET = process.env.BETTER_AUTH_SECRET;
const SKIP_EXIT = 78;
const UID = "smoke-mcp-consent-user";
const CLIENT_NAME = "smoke-mcp-consent-client";
const SESSION_TOKEN = "smoke-mcp-consent-session";
const REDIRECT_URI = "http://127.0.0.1:9999/callback";
const SCRIPT_URI = "javascript:void(0)//";

const db = getDb();

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function cleanup(): Promise<void> {
  await db
    .delete(oauthApplication)
    .where(eq(oauthApplication.name, CLIENT_NAME));
  await db.delete(user).where(eq(user.id, UID));
}

function sessionCookie(secret: string): string {
  const signature = createHmac("sha256", secret)
    .update(SESSION_TOKEN)
    .digest("base64");
  const value = encodeURIComponent(`${SESSION_TOKEN}.${signature}`);
  const securePrefix = ORIGIN.startsWith("https://") ? "__Secure-" : "";
  return `${securePrefix}${COOKIE_PREFIX}.session_token=${value}`;
}

async function seed(): Promise<void> {
  const now = new Date();
  await db.insert(user).values({
    id: UID,
    name: UID,
    email: `${UID}@example.test`,
    emailVerified: true,
  });
  await db.insert(session).values({
    id: SESSION_TOKEN,
    token: SESSION_TOKEN,
    userId: UID,
    expiresAt: new Date(now.getTime() + 3_600_000),
    createdAt: now,
    updatedAt: now,
  });
}

function exchange(clientId: string, code: string, verifier: string) {
  return fetch(`${BASE}/api/auth/mcp/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
    }),
  });
}

async function main(secret: string): Promise<void> {
  await cleanup();
  await seed();
  const headers = { cookie: sessionCookie(secret), origin: ORIGIN };

  const registered = await fetch(`${BASE}/api/auth/mcp/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: [REDIRECT_URI, `https://a.example.com,${SCRIPT_URI}`],
      token_endpoint_auth_method: "none",
    }),
  });
  assert(registered.ok, "a client can register itself");
  const { client_id: clientId } = (await registered.json()) as {
    client_id: string;
  };

  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    scope: MCP_SCOPES.read,
    state: "smoke",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  const scriptQuery = new URLSearchParams(query);
  scriptQuery.set("redirect_uri", SCRIPT_URI);
  const script = await fetch(`${BASE}/api/auth/mcp/authorize?${scriptQuery}`, {
    headers,
    redirect: "manual",
  });
  assert(script.status === 400, "a script address is never a redirect target");

  const authorized = await fetch(`${BASE}/api/auth/mcp/authorize?${query}`, {
    headers,
    redirect: "manual",
  });
  const location = new URL(authorized.headers.get("location") ?? "", ORIGIN);
  assert(
    location.pathname === MCP_CONSENT_PATH,
    "a signed-in user is sent to the consent page, not back to the client",
  );
  const consentCode = location.searchParams.get("consent_code") ?? "";

  const early = await exchange(clientId, consentCode, verifier);
  assert(!early.ok, "a code without consent cannot be exchanged");

  const wrapped = await fetch(`${BASE}/api/auth/mcp/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: clientId,
      code: [consentCode],
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
    }),
  });
  assert(!wrapped.ok, "wrapping the code in a list does not skip consent");

  const pending = await fetch(
    `${BASE}/api/mcp/consent?consent_code=${consentCode}`,
    { headers },
  );
  const details = (await pending.json()) as {
    clientName: string;
    redirectTo: string;
  };
  assert(
    details.clientName === CLIENT_NAME &&
      details.redirectTo === "http://127.0.0.1:9999",
    "the consent page learns the client name and where access goes",
  );

  const consented = await fetch(`${BASE}/api/auth/oauth2/consent`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ accept: true, consent_code: consentCode }),
  });
  const { redirectURI } = (await consented.json()) as { redirectURI: string };
  const code = new URL(redirectURI).searchParams.get("code") ?? "";
  const issued = await exchange(clientId, code, verifier);
  assert(issued.ok, "the code works after the user allows access");
}

if (!SECRET || !process.env.DATABASE_URL) process.exit(SKIP_EXIT);
try {
  await main(SECRET);
} finally {
  await cleanup();
}
process.exit(0);
