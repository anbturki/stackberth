// MCP service + build + env-var write tools: a write-scoped token drives
// the DB-testable write surface - create_service (image builder), update_service,
// issue_deploy_token, set_env_vars (+ secret stays masked on readback),
// bulk_paste_env_vars, cancel_build (a queued build with no k8s Job cancels
// without touching a cluster), archive_service - then a read-scoped token is
// refused create_service. deploy_service / redeploy_service (enqueue a real
// build / apply manifests) and delete_service (removes workloads across every
// env namespace) all reach a live cluster, so they are exercised in the live
// walk, not here. Idempotent: seeds by stable id, cleans by org cascade.
// Needs DATABASE_URL + STACKBERTH_CREDENTIALS_ENC_KEY (env-var encryption).

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { BUILD_JOB_STATUS } from "@aliturki/stackberth-common/schemas";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  buildJob,
  environment,
  member,
  oauthAccessToken,
  organization,
  project,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-sw-user";
const OA = "smoke-mcp-sw-org";
const WRITE_TOKEN = "smoke-mcp-sw-write-token";
const READ_TOKEN = "smoke-mcp-sw-read-token";
const P1 = "smoke-mcp-sw-project-1";
const E1 = "smoke-mcp-sw-env-1";
const BJ = "smoke-mcp-sw-build";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(buildJob).where(eq(buildJob.organizationId, OA));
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

async function seedProject(
  projectId: string,
  envId: string,
  now: Date,
): Promise<void> {
  await db
    .insert(project)
    .values({
      id: projectId,
      organizationId: OA,
      slug: projectId,
      displayName: projectId,
      createdBy: UID,
    })
    .onConflictDoNothing();
  await db
    .insert(environment)
    .values({
      id: envId,
      projectId,
      slug: "production",
      displayName: "Production",
      isProduction: true,
      createdAt: now,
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
    "smoke-mcp-sw-write-tokrow",
    WRITE_TOKEN,
    MCP_SCOPES.write,
    now,
  );
  await seedToken("smoke-mcp-sw-read-tokrow", READ_TOKEN, MCP_SCOPES.read, now);
  await seedProject(P1, E1, now);
}

async function seedBuildForService(
  serviceId: string,
  now: Date,
): Promise<void> {
  await db
    .insert(buildJob)
    .values({
      id: BJ,
      organizationId: OA,
      serviceId,
      environmentId: E1,
      dockerfilePath: "Dockerfile",
      buildContext: ".",
      status: BUILD_JOB_STATUS.QUEUED,
      triggeredBy: UID,
      queuedAt: now,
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
  const now = new Date();

  await call(WRITE_TOKEN, "select_workspace", { organizationId: OA });

  const created = await call<{ id: string; slug: string; builder: string }>(
    WRITE_TOKEN,
    "create_service",
    {
      projectId: P1,
      displayName: "Api Write Smoke",
      builder: "image",
      imageRef: "ghcr.io/example/app:v1",
    },
  );
  assert(
    !created.isError && created.data.builder === "image",
    "create_service creates an image service",
  );
  const serviceId = created.data.id;

  const updated = await call<{ port: number }>(WRITE_TOKEN, "update_service", {
    serviceId,
    port: 8080,
  });
  assert(
    !updated.isError && updated.data.port === 8080,
    "update_service changes the port",
  );

  const token = await call<{ id: string; token: string }>(
    WRITE_TOKEN,
    "issue_deploy_token",
    { serviceId },
  );
  assert(
    !token.isError &&
      typeof token.data.token === "string" &&
      token.data.token.length > 0,
    "issue_deploy_token returns a plaintext token",
  );

  const setResult = await call<{ applied: number; deleted: number }>(
    WRITE_TOKEN,
    "set_env_vars",
    {
      level: "service",
      targetId: serviceId,
      upserts: [
        { key: "PUBLIC_FLAG", value: "on", isSecret: false },
        { key: "API_SECRET", value: "s3cr3t", isSecret: true },
      ],
    },
  );
  assert(
    !setResult.isError && setResult.data.applied === 2,
    "set_env_vars applies both vars at service scope",
  );

  const listed = await call<{
    envVars: Array<{ key: string; value: string | null; isSecret: boolean }>;
  }>(WRITE_TOKEN, "list_env_vars", { level: "service", targetId: serviceId });
  const secret = listed.data.envVars.find((v) => v.key === "API_SECRET");
  const publicVar = listed.data.envVars.find((v) => v.key === "PUBLIC_FLAG");
  assert(
    secret?.isSecret === true && secret?.value === null,
    "the secret var reads back masked (value null)",
  );
  assert(publicVar?.key === "PUBLIC_FLAG", "the non-secret var reads back");

  const pasted = await call<{ added: string[] }>(
    WRITE_TOKEN,
    "bulk_paste_env_vars",
    { level: "service", targetId: serviceId, text: "ALPHA=1\nBETA=2" },
  );
  assert(
    !pasted.isError &&
      pasted.data.added.includes("ALPHA") &&
      pasted.data.added.includes("BETA"),
    "bulk_paste_env_vars adds pasted keys",
  );

  await seedBuildForService(serviceId, now);
  const cancelled = await call<{ status: string }>(
    WRITE_TOKEN,
    "cancel_build",
    {
      buildId: BJ,
    },
  );
  assert(
    !cancelled.isError && cancelled.data.status === BUILD_JOB_STATUS.CANCELLED,
    "cancel_build marks a queued build cancelled",
  );

  const archived = await call<{ deletedAt: string | null }>(
    WRITE_TOKEN,
    "archive_service",
    { serviceId },
  );
  assert(
    !archived.isError && archived.data.deletedAt !== null,
    "archive_service soft-archives the service",
  );

  await call(READ_TOKEN, "select_workspace", { organizationId: OA });
  const refused = await call<{ error?: string }>(READ_TOKEN, "create_service", {
    projectId: P1,
    displayName: "Should Not Exist",
    builder: "image",
    imageRef: "ghcr.io/example/nope:v1",
  });
  assert(
    refused.isError,
    "a read-scoped token is refused create_service (write gate enforced)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-service-writes smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
