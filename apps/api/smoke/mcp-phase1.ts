// Read + logs visibility transcript: one read token, one
// session. Seeds a full resource tree in a workspace, then walks the entire
// read + logs + docs surface end to end - proving the tools compose in a single
// session (tool registration, cross-tool state carryover, no leak on the happy
// path). Per-tool curation/isolation is covered by the sub-smokes; this is the
// integration walk. Idempotent. Needs DATABASE_URL.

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
  serviceDeploy,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-p1-user";
const OA = "smoke-mcp-p1-org";
const TOKEN = "smoke-mcp-p1-token";
const P = "smoke-mcp-p1-project";
const E = "smoke-mcp-p1-env";
const S = "smoke-mcp-p1-service";
const B = "smoke-mcp-p1-build";
const ST = "smoke-mcp-p1-step";
const D = "smoke-mcp-p1-deploy";

const EXPECTED_TOOL_COUNT = 104;

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(buildStep).where(eq(buildStep.id, ST));
  await db.delete(buildJob).where(eq(buildJob.id, B));
  await db.delete(serviceDeploy).where(eq(serviceDeploy.id, D));
  await db.delete(service).where(eq(service.id, S));
  await db.delete(environment).where(eq(environment.id, E));
  await db.delete(project).where(eq(project.id, P));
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
      id: "smoke-mcp-p1-tokrow",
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
      displayName: "Phase1 Project",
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
      displayName: "Phase1 Service",
      createdBy: UID,
    })
    .onConflictDoNothing();
  await db
    .insert(buildJob)
    .values({
      id: B,
      organizationId: OA,
      serviceId: S,
      environmentId: E,
      dockerfilePath: "Dockerfile",
      buildContext: ".",
      status: "succeeded",
      triggeredBy: UID,
      queuedAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(buildStep)
    .values({
      id: ST,
      buildJobId: B,
      ordinal: 1,
      name: "build",
      status: "succeeded",
      logBytes: "build succeeded",
    })
    .onConflictDoNothing();
  await db
    .insert(serviceDeploy)
    .values({
      id: D,
      organizationId: OA,
      slug: S,
      kind: "namespace",
      spec: {},
      status: "succeeded",
      serviceId: S,
      environmentId: E,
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
    tools?: Array<{ name: string }>;
    resources?: Array<{ uri: string }>;
    contents?: Array<{ text?: string }>;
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

async function callJson<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const body = await rpc("tools/call", { name, arguments: args });
  return JSON.parse(body.result?.content?.[0]?.text ?? "{}") as T;
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  const tools = (await rpc("tools/list", {})).result?.tools ?? [];
  const names = new Set(tools.map((t) => t.name));
  assert(
    tools.length === EXPECTED_TOOL_COUNT,
    `tools/list advertises the full read surface (${EXPECTED_TOOL_COUNT} tools)`,
  );
  for (const required of [
    "whoami",
    "select_workspace",
    "list_projects",
    "get_build_logs",
    "list_managed_services",
    "list_credentials",
    "search_docs",
  ]) {
    assert(names.has(required), `tools/list includes ${required}`);
  }

  await callJson("select_workspace", { organizationId: OA });
  const who = await callJson<{
    workspace?: { organizationId?: string };
    workspaceSelected?: boolean;
  }>("whoami", {});
  assert(
    who.workspaceSelected === true && who.workspace?.organizationId === OA,
    "whoami reflects the selected workspace (cross-tool state carries)",
  );

  const projects = await callJson<{ projects: Array<{ id: string }> }>(
    "list_projects",
    {},
  );
  assert(
    projects.projects.some((p) => p.id === P),
    "navigate: list_projects shows the project",
  );

  const services = await callJson<{ services: Array<{ id: string }> }>(
    "list_services",
    { projectId: P },
  );
  assert(
    services.services.some((s) => s.id === S),
    "navigate: list_services shows the service",
  );

  const builds = await callJson<{ builds: Array<{ id: string }> }>(
    "list_builds",
    {
      serviceId: S,
    },
  );
  assert(
    builds.builds.some((b) => b.id === B),
    "navigate: list_builds shows the build",
  );

  const logs = await callJson<{ steps: Array<{ logBytes: string | null }> }>(
    "get_build_logs",
    { buildId: B },
  );
  assert(
    logs.steps.some((s) => s.logBytes === "build succeeded"),
    "logs: get_build_logs returns the captured build output",
  );

  const deploys = await callJson<{ deploys: Array<{ id: string }> }>(
    "list_deploys",
    { serviceId: S },
  );
  assert(
    deploys.deploys.some((d) => d.id === D),
    "navigate: list_deploys shows the deploy",
  );

  for (const platformTool of [
    "list_managed_services",
    "list_clusters",
    "list_templates",
    "list_credentials",
    "list_github_installations",
  ]) {
    const body = await rpc("tools/call", { name: platformTool, arguments: {} });
    assert(
      body.result && !("isError" in body.result),
      `platform: ${platformTool} responds without error`,
    );
  }

  const search = await callJson<{ results: Array<{ id: string }> }>(
    "search_docs",
    {
      query: "workspace",
    },
  );
  assert(search.results.length > 0, "docs: search_docs returns a hit");

  const docList = (await rpc("resources/list", {})).result?.resources ?? [];
  assert(
    docList.some((r) => r.uri.startsWith("docs://")),
    "docs: a docs:// resource is listed",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-phase1 smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
