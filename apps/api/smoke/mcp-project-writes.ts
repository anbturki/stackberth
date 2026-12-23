// MCP project + environment write tools: a write-scoped token drives the
// full project lifecycle - create (auto prod env), rename, add/rename/delete an
// environment, archive, restore - then a read-scoped token is refused a mutating
// tool (scope enforcement). Idempotent: seeds by stable id, cleans the org's
// projects by cascade. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  member,
  oauthAccessToken,
  organization,
  project,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-pw-user";
const OA = "smoke-mcp-pw-org";
const WRITE_TOKEN = "smoke-mcp-pw-write-token";
const READ_TOKEN = "smoke-mcp-pw-read-token";

const db = getDb();

async function cleanup(): Promise<void> {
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
    "smoke-mcp-pw-write-tokrow",
    WRITE_TOKEN,
    MCP_SCOPES.write,
    now,
  );
  await seedToken("smoke-mcp-pw-read-tokrow", READ_TOKEN, MCP_SCOPES.read, now);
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
  result?: {
    isError?: boolean;
    content?: Array<{ text?: string }>;
  };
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
    project: { id: string; slug: string; displayName: string };
    environments: Array<{ id: string; slug: string; isProduction: boolean }>;
  }>(WRITE_TOKEN, "create_project", { displayName: "P2 Write Smoke" });
  assert(
    !created.isError && created.data.project.slug === "p2-write-smoke",
    "create_project derives a slug from the display name",
  );
  const projectId = created.data.project.id;
  const prodEnv = created.data.environments.find((e) => e.isProduction);
  assert(
    prodEnv?.slug === "production",
    "create_project auto-creates the production environment",
  );

  const listed = await call<{ projects: Array<{ id: string }> }>(
    WRITE_TOKEN,
    "list_projects",
    {},
  );
  assert(
    listed.data.projects.some((p) => p.id === projectId),
    "list_projects shows the new project",
  );

  const renamed = await call<{ displayName: string }>(
    WRITE_TOKEN,
    "update_project",
    { projectId, displayName: "P2 Renamed" },
  );
  assert(
    !renamed.isError && renamed.data.displayName === "P2 Renamed",
    "update_project renames the project",
  );

  const env = await call<{ id: string; slug: string }>(
    WRITE_TOKEN,
    "create_environment",
    { projectId, slug: "staging", displayName: "Staging" },
  );
  assert(
    !env.isError && env.data.slug === "staging",
    "create_environment adds a non-prod environment",
  );
  const envId = env.data.id;

  const envRenamed = await call<{ displayName: string }>(
    WRITE_TOKEN,
    "update_environment",
    { projectId, environmentId: envId, displayName: "Staging Renamed" },
  );
  assert(
    !envRenamed.isError && envRenamed.data.displayName === "Staging Renamed",
    "update_environment renames the environment",
  );

  const prodDelete = await call<{ error?: string }>(
    WRITE_TOKEN,
    "delete_environment",
    { projectId, environmentId: prodEnv?.id ?? "" },
  );
  assert(
    prodDelete.isError,
    "delete_environment refuses to delete the production environment",
  );

  const envDeleted = await call<{ deleted: boolean; environmentId: string }>(
    WRITE_TOKEN,
    "delete_environment",
    { projectId, environmentId: envId },
  );
  assert(
    !envDeleted.isError && envDeleted.data.deleted === true,
    "delete_environment removes an empty non-prod environment",
  );

  const archived = await call<{ deletedAt: string | null }>(
    WRITE_TOKEN,
    "delete_project",
    { projectId },
  );
  assert(
    !archived.isError && archived.data.deletedAt !== null,
    "delete_project soft-deletes the project",
  );

  const deletedList = await call<{ projects: Array<{ id: string }> }>(
    WRITE_TOKEN,
    "list_projects",
    { includeDeleted: true },
  );
  assert(
    deletedList.data.projects.some((p) => p.id === projectId),
    "list_projects(includeDeleted) shows the archived project",
  );

  const restored = await call<{ deletedAt: string | null }>(
    WRITE_TOKEN,
    "restore_project",
    { projectId },
  );
  assert(
    !restored.isError && restored.data.deletedAt === null,
    "restore_project un-archives the project",
  );

  await call(READ_TOKEN, "select_workspace", { organizationId: OA });
  const refused = await call<{ error?: string }>(READ_TOKEN, "create_project", {
    displayName: "Should Not Exist",
  });
  assert(
    refused.isError,
    "a read-scoped token is refused create_project (write gate enforced)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-project-writes smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
