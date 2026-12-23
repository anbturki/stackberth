// MCP managed-service write tools: a write-scoped token creates a managed
// Postgres (provisioning runs in the background, so the row starts pending),
// renames it via update, and confirms the returned view curates the spec out.
// A read-scoped token is refused both create_managed_service and the write-gated
// get_managed_service_credentials - the scope gate fires before any cluster call,
// which is why the credential/rotate/delete tools (all live-cluster) are otherwise
// exercised in the live walk, not here. Idempotent: seeds by stable id, cleans by org
// cascade. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { MANAGED_SERVICE_STATUS } from "@aliturki/stackberth-common/schemas";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  environment,
  managedService,
  member,
  oauthAccessToken,
  organization,
  project,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-msw-user";
const OA = "smoke-mcp-msw-org";
const WRITE_TOKEN = "smoke-mcp-msw-write-token";
const READ_TOKEN = "smoke-mcp-msw-read-token";
const P = "smoke-mcp-msw-project";
const E = "smoke-mcp-msw-env";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(managedService).where(eq(managedService.organizationId, OA));
  await db.delete(project).where(eq(project.organizationId, OA));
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
    "smoke-mcp-msw-write-tokrow",
    WRITE_TOKEN,
    MCP_SCOPES.write,
    now,
  );
  await seedToken(
    "smoke-mcp-msw-read-tokrow",
    READ_TOKEN,
    MCP_SCOPES.read,
    now,
  );
  await db
    .insert(project)
    .values({
      id: P,
      organizationId: OA,
      slug: P,
      displayName: P,
      createdBy: UID,
    })
    .onConflictDoNothing();
  await db
    .insert(environment)
    .values({
      id: E,
      projectId: P,
      slug: "production",
      displayName: "Production",
      isProduction: true,
      createdAt: now,
    })
    .onConflictDoNothing();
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

  const created = await call<{
    id: string;
    kind: string;
    slug: string;
    status: string;
    spec?: unknown;
  }>(WRITE_TOKEN, "create_managed_service", {
    projectId: P,
    slug: "smokedb",
    spec: { kind: "postgres" },
  });
  assert(
    !created.isError && created.data.kind === "postgres",
    "create_managed_service provisions a Postgres row",
  );
  assert(
    created.data.status === MANAGED_SERVICE_STATUS.PENDING,
    "the new managed service starts pending (background provisioning)",
  );
  assert(
    created.data.spec === undefined,
    "the returned view curates the spec out (no bootstrap password leak)",
  );
  const managedServiceId = created.data.id;

  const renamed = await call<{ displayName: string }>(
    WRITE_TOKEN,
    "update_managed_service",
    { managedServiceId, displayName: "Renamed DB" },
  );
  assert(
    !renamed.isError && renamed.data.displayName === "Renamed DB",
    "update_managed_service renames the managed service",
  );

  await call(READ_TOKEN, "select_workspace", { organizationId: OA });
  const refusedCreate = await call<{ error?: string }>(
    READ_TOKEN,
    "create_managed_service",
    { projectId: P, slug: "nope", spec: { kind: "postgres" } },
  );
  assert(
    refusedCreate.isError,
    "a read-scoped token is refused create_managed_service",
  );

  const refusedCreds = await call<{ error?: string }>(
    READ_TOKEN,
    "get_managed_service_credentials",
    { managedServiceId },
  );
  assert(
    refusedCreds.isError,
    "a read-scoped token is refused get_managed_service_credentials (write-gated secret)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-managed-service-writes smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
