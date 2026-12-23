// MCP template + credential write tools: a write-scoped token creates a
// template, publishes a version, then stores + deletes a provider credential
// (payload encrypted, never echoed). A read-scoped token is refused both
// create_cluster and create_credential (scope gate). The cluster write tools
// (create/change-tier/delete), install_template/upgrade/delete-instance, and
// get_github_install_url all reach a live cluster or need GitHub App config, so
// their execution is exercised in the live walk, not here. Idempotent: seeds by stable
// id, cleans by org cascade. Needs DATABASE_URL + STACKBERTH_CREDENTIALS_ENC_KEY.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  member,
  oauthAccessToken,
  organization,
  providerCredentials,
  template,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-cw-user";
const OA = "smoke-mcp-cw-org";
const WRITE_TOKEN = "smoke-mcp-cw-write-token";
const READ_TOKEN = "smoke-mcp-cw-read-token";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(providerCredentials).where(eq(providerCredentials.orgId, OA));
  await db.delete(template).where(eq(template.organizationId, OA));
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
  await db.delete(member).where(eq(member.userId, UID));
  await db.delete(organization).where(eq(organization.id, OA));
  await db.delete(user).where(eq(user.id, UID));
}

async function seedToken(
  id: string,
  token: string,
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
      userId: UID,
      scopes,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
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
  await seedToken(
    "smoke-mcp-cw-write-tokrow",
    WRITE_TOKEN,
    MCP_SCOPES.write,
    now,
  );
  await seedToken("smoke-mcp-cw-read-tokrow", READ_TOKEN, MCP_SCOPES.read, now);
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function rpc(
  token: string,
  method: string,
  params: Record<string, unknown>,
): Promise<{
  result?: { isError?: boolean; content?: Array<{ text?: string }> };
}> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return res.json();
}

async function call<T>(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ data: T; isError: boolean }> {
  const body = await rpc(token, "tools/call", { name, arguments: args });
  const text = body.result?.content?.[0]?.text ?? "{}";
  return {
    data: JSON.parse(text) as T,
    isError: body.result?.isError === true,
  };
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  await call(WRITE_TOKEN, "select_workspace", { organizationId: OA });

  const template_ = await call<{ id: string; slug: string }>(
    WRITE_TOKEN,
    "create_template",
    {
      slug: "smoke-tmpl",
      displayName: "Smoke Template",
      description: "A template created by the catalog-writes smoke",
      category: "database",
      icon: null,
    },
  );
  assert(
    !template_.isError && template_.data.slug === "smoke-tmpl",
    "create_template creates a template",
  );

  const version = await call<{ id: string; version: string; spec?: unknown }>(
    WRITE_TOKEN,
    "publish_template_version",
    {
      templateId: template_.data.id,
      version: "1.0.0",
      spec: { image: "nginx:latest" },
    },
  );
  assert(
    !version.isError && version.data.version === "1.0.0",
    "publish_template_version publishes a version",
  );
  assert(
    version.data.spec === undefined,
    "the version view curates the Helm/manifest spec out",
  );

  const credential = await call<{
    id: string;
    kind: string;
    payloadEncryptedB64?: unknown;
    payload?: unknown;
  }>(WRITE_TOKEN, "create_credential", {
    kind: "github",
    label: "Smoke API Key",
    account: "smoke-account",
    authMethod: "api-key",
    payload: { kind: "api-key", token: "ghp_smoke_secret_value" },
  });
  assert(
    !credential.isError && credential.data.kind === "github",
    "create_credential stores a provider credential",
  );
  assert(
    credential.data.payloadEncryptedB64 === undefined &&
      credential.data.payload === undefined,
    "the credential view never echoes the encrypted payload",
  );

  const deleted = await call<{ deleted: boolean }>(
    WRITE_TOKEN,
    "delete_credential",
    { credentialId: credential.data.id },
  );
  assert(
    !deleted.isError && deleted.data.deleted === true,
    "delete_credential removes the credential",
  );

  await call(READ_TOKEN, "select_workspace", { organizationId: OA });
  const refusedCluster = await call<{ error?: string }>(
    READ_TOKEN,
    "create_cluster",
    { slug: "nope", displayName: "Nope" },
  );
  assert(
    refusedCluster.isError,
    "a read-scoped token is refused create_cluster",
  );

  const refusedCred = await call<{ error?: string }>(
    READ_TOKEN,
    "create_credential",
    {
      kind: "github",
      label: "nope",
      account: "nope",
      authMethod: "api-key",
      payload: { kind: "api-key", token: "ghp_nope" },
    },
  );
  assert(
    refusedCred.isError,
    "a read-scoped token is refused create_credential",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-catalog-writes smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
