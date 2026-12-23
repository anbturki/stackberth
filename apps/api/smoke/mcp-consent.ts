// OAuth consent for MCP clients, against a running api: a client can never skip
// the consent page, get a code before approval, or change what was approved. Needs
// DATABASE_URL and BETTER_AUTH_SECRET.

import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  COOKIE_PREFIX,
  MCP_CONSENT_PATH,
  MCP_SCOPES,
} from "@aliturki/stackberth-common/constants";
import { getDb } from "@aliturki/stackberth-db";
import { oauthClient, session, user } from "@aliturki/stackberth-db/schema";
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
  await db.delete(oauthClient).where(eq(oauthClient.name, CLIENT_NAME));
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
  return fetch(`${BASE}/api/auth/oauth2/token`, {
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

function register(redirectUris: string[]) {
  return fetch(`${BASE}/api/auth/oauth2/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: "none",
    }),
  });
}

type SignedInHeaders = { cookie: string; origin: string };

function authorize(query: URLSearchParams, headers: SignedInHeaders) {
  return fetch(`${BASE}/api/auth/oauth2/authorize?${query}`, {
    headers,
    redirect: "manual",
  });
}

async function expectConsentPage(
  query: URLSearchParams,
  headers: SignedInHeaders,
): Promise<string> {
  const response = await authorize(query, headers);
  const location = new URL(response.headers.get("location") ?? "", ORIGIN);
  assert(
    location.pathname === MCP_CONSENT_PATH &&
      !location.searchParams.has("code"),
    `prompt=${query.get("prompt")}: the user gets the consent page and no code exists yet`,
  );
  return location.searchParams.toString();
}

function consentDetails(oauthQuery: string, headers: SignedInHeaders) {
  const query = new URLSearchParams({ oauth_query: oauthQuery });
  return fetch(`${BASE}/api/mcp/consent?${query}`, { headers });
}

function consent(oauthQuery: string, headers: SignedInHeaders) {
  return fetch(`${BASE}/api/auth/oauth2/consent`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ accept: true, oauth_query: oauthQuery }),
  });
}

async function main(secret: string): Promise<void> {
  await cleanup();
  await seed();
  const headers = { cookie: sessionCookie(secret), origin: ORIGIN };

  const scripted = await register([REDIRECT_URI, SCRIPT_URI]);
  assert(!scripted.ok, "a client cannot register a script address");
  const hidden = await register([`https://a.example.com,${SCRIPT_URI}`]);
  assert(!hidden.ok, "a script address cannot hide behind a comma");

  const registered = await register([REDIRECT_URI]);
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
  const script = await authorize(scriptQuery, headers);
  assert(
    !(script.headers.get("location") ?? "").startsWith("javascript:"),
    "a script address is never a redirect target",
  );

  const signedQuery = await expectConsentPage(query, headers);

  const tampered = new URLSearchParams(signedQuery);
  tampered.set("scope", MCP_SCOPES.admin);
  const forged = await consent(tampered.toString(), headers);
  assert(!forged.ok, "access cannot be raised after the user saw the page");
  const forgedDetails = await consentDetails(tampered.toString(), headers);
  assert(!forgedDetails.ok, "the consent page refuses a changed request");

  const pending = await consentDetails(signedQuery, headers);
  const details = (await pending.json()) as {
    clientName: string;
    redirectTo: string;
  };
  assert(
    details.clientName === CLIENT_NAME &&
      details.redirectTo === "http://127.0.0.1:9999",
    "the consent page learns the client name and where access goes",
  );

  const consented = await consent(signedQuery, headers);
  const { url } = (await consented.json()) as { url: string };
  const code = new URL(url).searchParams.get("code") ?? "";
  const issued = await exchange(clientId, code, verifier);
  assert(issued.ok, "the code works after the user allows access");
  const { access_token: accessToken } = (await issued.json()) as {
    access_token: string;
  };
  const replayed = await exchange(clientId, code, verifier);
  assert(!replayed.ok, "a code works once");

  const tools = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert(tools.ok, "the issued token opens /mcp");

  const silent = new URLSearchParams(query);
  silent.set("prompt", "none");
  await expectConsentPage(silent, headers);
}

if (!SECRET || !process.env.DATABASE_URL) process.exit(SKIP_EXIT);
try {
  await main(SECRET);
} finally {
  await cleanup();
}
process.exit(0);
