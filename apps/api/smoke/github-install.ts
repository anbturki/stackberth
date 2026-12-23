// Connecting GitHub: the code never leaves the platform's own origin, another
// domain needs the installer's approval, and only a repository admin can connect.
// Runs the real routes and database in this process; only GitHub is simulated.
// Needs DATABASE_URL and the encryption keys.

import { createHmac, generateKeyPairSync } from "node:crypto";
import { getDb, providerCredentialRepository } from "@stackberth/db";
import {
  member,
  organization,
  providerCredentials,
  session,
  tenant,
  user,
} from "@stackberth/db/schema";
import { eq } from "drizzle-orm";
import { Elysia } from "elysia";
import {
  COOKIE_PREFIX,
  GITHUB_CONNECT_PATH,
  GITHUB_CONNECT_PROBLEM,
  PLATFORM_TENANT_ID,
} from "stackberth-common/constants";
import type { GithubInstallState, OrgId } from "stackberth-common/schemas";

const SKIP_EXIT = 78;
const SECRET = process.env.BETTER_AUTH_SECRET;
if (!process.env.DATABASE_URL || !SECRET) {
  console.error("DATABASE_URL and BETTER_AUTH_SECRET are required");
  process.exit(SKIP_EXIT);
}

const PLATFORM = "http://localhost:3600";
const OTHER_DOMAIN = "https://console.smoke-reseller.test";
const CODE = "smoke-github-code";
const ID = "smoke-github-install";
const STRANGER = "smoke-github-install-stranger";
const INSTALLATION_ID = 987_654;

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
Object.assign(process.env, {
  STACKBERTH_PUBLIC_ORIGIN: PLATFORM,
  GITHUB_APP_ID: "1",
  GITHUB_APP_SLUG: "smoke",
  GITHUB_APP_CLIENT_ID: "smoke-client",
  GITHUB_APP_CLIENT_SECRET: "smoke-secret",
  GITHUB_APP_PRIVATE_KEY_BASE64: Buffer.from(privateKey).toString("base64"),
});

let installerIsAdmin = true;
let codeIsValid = true;

function githubReply(url: URL): unknown {
  if (url.pathname === "/login/oauth/access_token") {
    if (!codeIsValid) return { error: "bad_verification_code" };
    return { access_token: "smoke", token_type: "bearer", scope: "" };
  }
  if (url.pathname.endsWith("/access_tokens")) {
    const expires_at = new Date(Date.now() + 3_600_000).toISOString();
    return { token: "smoke", expires_at, permissions: {} };
  }
  if (url.pathname === "/installation/repositories") {
    return { total_count: 2, repositories: [{ id: 1 }] };
  }
  if (url.pathname.startsWith("/user/installations/")) {
    const own = { id: 1, permissions: { admin: true } };
    const shared = { id: 2, permissions: { admin: installerIsAdmin } };
    return { total_count: 2, repositories: [own, shared] };
  }
  return {
    id: INSTALLATION_ID,
    account: { id: 7, login: "smoke-account", type: "User" },
    repository_selection: "all",
    permissions: {},
    events: [],
  };
}

const realFetch = globalThis.fetch;
globalThis.fetch = Object.assign(
  async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!["api.github.com", "github.com"].includes(url.host)) {
      return realFetch(input, init);
    }
    return Response.json(githubReply(url));
  },
  { preconnect: realFetch.preconnect },
);

const { errorPlugin } = await import("../src/plugins/error.plugin");
const { githubRoute } = await import("../src/routes/github");
const { signState } = await import("../src/lib/signed-state");
const app = new Elysia().use(errorPlugin).use(githubRoute);
const db = getDb();

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

function callbackPath(returnOrigin: string, path = "/callback"): string {
  const state = signState<GithubInstallState>({
    orgId: ID,
    userId: ID,
    returnOrigin,
    nonce: "smoke",
    exp: Math.floor(Date.now() / 1000) + 300,
  });
  const query = new URLSearchParams({
    state,
    code: CODE,
    installation_id: String(INSTALLATION_ID),
    setup_action: "install",
  });
  return `${path}?${query}`;
}

function call(path: string, init?: RequestInit): Promise<Response> {
  const url = `${PLATFORM}/api/integrations/github${path}`;
  return app.handle(new Request(url, init));
}

function sessionCookie(userId: string): string {
  const signature = createHmac("sha256", SECRET as string)
    .update(userId)
    .digest("base64");
  const value = encodeURIComponent(`${userId}.${signature}`);
  return `${COOKIE_PREFIX}.session_token=${value}`;
}

function problemOf(response: Response): string | null {
  const url = new URL(response.headers.get("location") ?? "");
  return url.searchParams.get("problem");
}

function connections() {
  return providerCredentialRepository.listGithubInstallationsByOrg(ID as OrgId);
}

function approve(request: string): Promise<Response> {
  return call("/install-request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ request }),
  });
}

async function cleanup(): Promise<void> {
  await db.delete(providerCredentials).where(eq(providerCredentials.orgId, ID));
  await db.delete(organization).where(eq(organization.id, ID));
  await db.delete(user).where(eq(user.id, ID));
  await db.delete(user).where(eq(user.id, STRANGER));
}

async function seed(): Promise<void> {
  const now = new Date();
  await db
    .insert(tenant)
    .values({ id: PLATFORM_TENANT_ID, slug: "main", displayName: "Main" })
    .onConflictDoNothing();
  for (const id of [ID, STRANGER]) {
    await db.insert(user).values({
      id,
      name: id,
      email: `${id}@example.test`,
      emailVerified: true,
    });
    await db.insert(session).values({
      id,
      token: id,
      userId: id,
      expiresAt: new Date(now.getTime() + 3_600_000),
      createdAt: now,
      updatedAt: now,
    });
  }
  await db.insert(organization).values({
    id: ID,
    name: "Smoke workspace",
    slug: ID,
    createdAt: now,
    tenantId: PLATFORM_TENANT_ID,
  });
  await db
    .insert(member)
    .values({ id: ID, organizationId: ID, userId: ID, createdAt: now });
}

async function main(): Promise<void> {
  installerIsAdmin = false;
  const refused = await call(callbackPath(OTHER_DOMAIN));
  assert(
    problemOf(refused) === GITHUB_CONNECT_PROBLEM.notAdmin,
    "someone who is not an admin is refused",
  );
  installerIsAdmin = true;

  codeIsValid = false;
  const reused = await call(callbackPath(OTHER_DOMAIN));
  assert(
    problemOf(reused) === GITHUB_CONNECT_PROBLEM.expired,
    "a used code gets an explanation",
  );
  codeIsValid = true;

  const sent = await call(callbackPath(OTHER_DOMAIN));
  const target = new URL(sent.headers.get("location") ?? "");
  assert(
    target.origin === PLATFORM && target.pathname === GITHUB_CONNECT_PATH,
    "a workspace on another domain goes to the platform's approval page",
  );
  assert(!target.href.includes(CODE), "the GitHub code is not passed on");
  assert((await connections()).length === 0, "nothing is connected yet");

  const request = target.searchParams.get("request") ?? "";
  const pending = await call(`/install-request?${target.searchParams}`);
  const shown = (await pending.json()) as Record<string, string>;
  assert(
    shown.accountLogin === "smoke-account" &&
      shown.workspaceName === "Smoke workspace" &&
      shown.requestedBy === `${ID}@example.test` &&
      shown.returnHost === new URL(OTHER_DOMAIN).host,
    "the page names the account, workspace, requester and domain",
  );
  const forged = await approve(`x${request}`);
  assert(forged.status === 404, "a changed request is refused");
  const installState =
    new URLSearchParams(callbackPath(OTHER_DOMAIN).split("?")[1]).get(
      "state",
    ) ?? "";
  const unproven = await approve(installState);
  assert(unproven.status === 404, "an install link alone cannot be approved");

  const approved = await approve(request);
  const { url } = (await approved.json()) as { url: string };
  assert(
    url.startsWith(`${OTHER_DOMAIN}/`),
    "approval returns to the workspace",
  );
  assert((await connections()).length === 1, "approval connects the account");

  const direct = await call(callbackPath(PLATFORM));
  assert(
    direct.headers
      .get("location")
      ?.startsWith(`${PLATFORM}/api/integrations/github/callback/complete?`),
    "a workspace on the platform's origin finishes there",
  );
  const complete = callbackPath(PLATFORM, "/callback/complete");
  const stranger = await call(complete, {
    headers: { cookie: sessionCookie(STRANGER) },
  });
  assert(stranger.status === 403, "another signed-in user cannot finish it");
  const owner = await call(complete, {
    headers: { cookie: sessionCookie(ID) },
  });
  assert(owner.status === 302, "the user who started it can finish it");
  assert((await connections()).length === 1, "connecting again adds no copy");
}

await cleanup();
await seed();
let exitCode = 0;
try {
  await main();
} catch (err) {
  console.error(err);
  exitCode = 1;
} finally {
  await cleanup();
}
process.exit(exitCode);
