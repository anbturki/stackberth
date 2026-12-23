// MCP log tools: build-step + build logs over the live transport. Seeds a
// service + a build with two steps carrying captured log bytes in org A (+ a
// build with a step in org B), selects A, then asserts get_build_logs and
// get_build_step_log return the captured bytes in order, and that a build/step
// owned by another org is rejected (isolation). get_service_logs (live pod tail)
// and get_cluster_activity (live host feed) are exercised in the live walk, not here.
// Idempotent. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  buildJob,
  buildStep,
  environment,
  member,
  oauthAccessToken,
  organization,
  project,
  service,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-log-user";
const OA = "smoke-mcp-log-org-a";
const OB = "smoke-mcp-log-org-b";
const TOKEN = "smoke-mcp-log-token";
const P = "smoke-mcp-log-project";
const E = "smoke-mcp-log-env";
const S = "smoke-mcp-log-service";
const B = "smoke-mcp-log-build";
const B_OTHER = "smoke-mcp-log-build-other";
const ST1 = "smoke-mcp-log-step-1";
const ST2 = "smoke-mcp-log-step-2";
const ST_OTHER = "smoke-mcp-log-step-other";

const LOG1 = "cloning repository at deadbeef...\ndone.";
const LOG2 = "#1 building image\n#2 exporting layers\nbuild succeeded";
const LOG_OTHER = "OTHER ORG build log that must never be readable";

const db = getDb();

async function cleanup(): Promise<void> {
  for (const id of [ST1, ST2, ST_OTHER]) {
    await db.delete(buildStep).where(eq(buildStep.id, id));
  }
  for (const id of [B, B_OTHER]) {
    await db.delete(buildJob).where(eq(buildJob.id, id));
  }
  await db.delete(service).where(eq(service.id, S));
  await db.delete(environment).where(eq(environment.id, E));
  await db.delete(project).where(eq(project.id, P));
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
  await db.delete(member).where(eq(member.userId, UID));
  for (const id of [OA, OB]) {
    await db.delete(organization).where(eq(organization.id, id));
  }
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
    .values(
      [OA, OB].map((id) => ({
        id,
        name: id,
        slug: id,
        tenantId: PLATFORM_TENANT_ID,
        createdAt: now,
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(member)
    .values(
      [OA, OB].map((org) => ({
        id: `${UID}-${org}`,
        userId: UID,
        organizationId: org,
        role: "member",
        createdAt: now,
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(oauthAccessToken)
    .values({
      id: "smoke-mcp-log-tokrow",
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
    .insert(project)
    .values({
      id: P,
      organizationId: OA,
      slug: P,
      displayName: "Log Project",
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
    })
    .onConflictDoNothing();
  await db
    .insert(service)
    .values({
      id: S,
      organizationId: OA,
      projectId: P,
      slug: S,
      displayName: "Log Service",
      createdBy: UID,
    })
    .onConflictDoNothing();
  await db
    .insert(buildJob)
    .values([
      {
        id: B,
        organizationId: OA,
        serviceId: S,
        environmentId: E,
        dockerfilePath: "Dockerfile",
        buildContext: ".",
        status: "succeeded",
        triggeredBy: UID,
        queuedAt: now,
      },
      {
        id: B_OTHER,
        organizationId: OB,
        serviceId: S,
        environmentId: E,
        dockerfilePath: "Dockerfile",
        buildContext: ".",
        status: "succeeded",
        triggeredBy: UID,
        queuedAt: now,
      },
    ])
    .onConflictDoNothing();
  await db
    .insert(buildStep)
    .values([
      {
        id: ST1,
        buildJobId: B,
        ordinal: 1,
        name: "git-clone",
        status: "succeeded",
        logBytes: LOG1,
      },
      {
        id: ST2,
        buildJobId: B,
        ordinal: 2,
        name: "build",
        status: "succeeded",
        logBytes: LOG2,
      },
      {
        id: ST_OTHER,
        buildJobId: B_OTHER,
        ordinal: 1,
        name: "build",
        status: "succeeded",
        logBytes: LOG_OTHER,
      },
    ])
    .onConflictDoNothing();
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function call(
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError?: boolean; text: string }> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const body = (await res.json()) as {
    result?: { isError?: boolean; content?: Array<{ text?: string }> };
  };
  return {
    isError: body.result?.isError,
    text: body.result?.content?.[0]?.text ?? "{}",
  };
}

async function main(): Promise<void> {
  await cleanup();
  await seed();
  await call("select_workspace", { organizationId: OA });

  const logs = await call("get_build_logs", { buildId: B });
  assert(!logs.isError, "get_build_logs succeeds for a build in the workspace");
  const parsed = JSON.parse(logs.text) as {
    steps: Array<{ ordinal: number; name: string; logBytes: string | null }>;
  };
  assert(
    parsed.steps.length === 2 &&
      parsed.steps[0]?.ordinal === 1 &&
      parsed.steps[1]?.ordinal === 2,
    "get_build_logs returns every step in ordinal order",
  );
  assert(
    parsed.steps[0]?.logBytes === LOG1 && parsed.steps[1]?.logBytes === LOG2,
    "get_build_logs returns each step's captured log bytes",
  );

  const stepLog = await call("get_build_step_log", { stepId: ST1 });
  assert(
    !stepLog.isError,
    "get_build_step_log succeeds for a step in the workspace",
  );
  assert(
    (JSON.parse(stepLog.text) as { logBytes: string }).logBytes === LOG1,
    "get_build_step_log returns the step's captured log bytes",
  );

  const otherBuild = await call("get_build_logs", { buildId: B_OTHER });
  assert(
    otherBuild.isError && !otherBuild.text.includes(LOG_OTHER),
    "get_build_logs rejects a build owned by another org (no log leak)",
  );

  const otherStep = await call("get_build_step_log", { stepId: ST_OTHER });
  assert(
    otherStep.isError && !otherStep.text.includes(LOG_OTHER),
    "get_build_step_log rejects a step whose build is owned by another org (no log leak)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-log-tools smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
