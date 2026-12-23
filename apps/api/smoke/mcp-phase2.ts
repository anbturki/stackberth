// Write surface transcript: one write token, one
// session. Walks the DB-testable write path end to end - select workspace,
// create a project, add a service, set env vars (secret masked on readback),
// provision a managed Postgres, publish a template version, store a provider
// credential - proving the write tools compose in a single session (registration,
// cross-tool state carryover, curated views on every hop). Per-tool scope-refusal
// and curation are covered by the sub-smokes; this is the integration walk. The
// live-cluster write tools (deploy/redeploy/delete-service, cluster CRUD,
// credential/rotate, template install/upgrade, github-url) are exercised in the live walk.
// Idempotent: cleans by org cascade. Needs DATABASE_URL + STACKBERTH_CREDENTIALS_ENC_KEY.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { MANAGED_SERVICE_STATUS } from "@aliturki/stackberth-common/schemas";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  managedService,
  member,
  oauthAccessToken,
  organization,
  project,
  providerCredentials,
  service,
  template,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-p2-user";
const OA = "smoke-mcp-p2-org";
const TOKEN = "smoke-mcp-p2-token";

const EXPECTED_TOOL_COUNT = 104;

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(providerCredentials).where(eq(providerCredentials.orgId, OA));
  await db.delete(template).where(eq(template.organizationId, OA));
  await db.delete(managedService).where(eq(managedService.organizationId, OA));
  await db.delete(service).where(eq(service.organizationId, OA));
  await db.delete(project).where(eq(project.organizationId, OA));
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
      id: "smoke-mcp-p2-tokrow",
      accessToken: TOKEN,
      refreshToken: `${TOKEN}-refresh`,
      accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
      refreshTokenExpiresAt: new Date(now.getTime() + 86_400_000),
      clientId: null,
      userId: UID,
      scopes: MCP_SCOPES.write,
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
    isError?: boolean;
    tools?: Array<{ name: string }>;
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

async function call<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<{ data: T; isError: boolean }> {
  const body = await rpc("tools/call", { name, arguments: args });
  const text = body.result?.content?.[0]?.text ?? "{}";
  return {
    data: JSON.parse(text) as T,
    isError: body.result?.isError === true,
  };
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  const tools = (await rpc("tools/list", {})).result?.tools ?? [];
  assert(
    tools.length === EXPECTED_TOOL_COUNT,
    `tools/list advertises the full surface (${EXPECTED_TOOL_COUNT} tools)`,
  );

  await call("select_workspace", { organizationId: OA });
  const who = await call<{
    workspace?: { organizationId?: string };
    workspaceSelected?: boolean;
  }>("whoami", {});
  assert(
    who.data.workspaceSelected === true &&
      who.data.workspace?.organizationId === OA,
    "whoami reflects the selected workspace (cross-tool state carries)",
  );

  const proj = await call<{
    project: { id: string; slug: string };
    environments: Array<{ id: string; isProduction: boolean }>;
  }>("create_project", { displayName: "Phase2 Write Smoke" });
  assert(
    !proj.isError && proj.data.project.slug === "phase2-write-smoke",
    "create_project derives a slug and returns the project",
  );
  const projectId = proj.data.project.id;
  assert(
    proj.data.environments.some((e) => e.isProduction),
    "create_project auto-creates the production environment",
  );

  const svc = await call<{ id: string; builder: string }>("create_service", {
    projectId,
    displayName: "Phase2 Service",
    builder: "image",
    imageRef: "ghcr.io/example/phase2:v1",
  });
  assert(
    !svc.isError && svc.data.builder === "image",
    "create_service adds an image service under the project",
  );
  const serviceId = svc.data.id;

  const setResult = await call<{ applied: number }>("set_env_vars", {
    level: "service",
    targetId: serviceId,
    upserts: [
      { key: "PUBLIC_FLAG", value: "on", isSecret: false },
      { key: "API_SECRET", value: "s3cr3t", isSecret: true },
    ],
  });
  assert(
    !setResult.isError && setResult.data.applied === 2,
    "set_env_vars applies both vars at service scope",
  );

  const listed = await call<{
    envVars: Array<{ key: string; value: string | null; isSecret: boolean }>;
  }>("list_env_vars", { level: "service", targetId: serviceId });
  const secret = listed.data.envVars.find((v) => v.key === "API_SECRET");
  assert(
    secret?.isSecret === true && secret?.value === null,
    "the secret var reads back masked (value null)",
  );

  const managed = await call<{ id: string; kind: string; status: string }>(
    "create_managed_service",
    { projectId, slug: "phase2db", spec: { kind: "postgres" } },
  );
  assert(
    !managed.isError && managed.data.kind === "postgres",
    "create_managed_service provisions a Postgres row",
  );
  assert(
    managed.data.status === MANAGED_SERVICE_STATUS.PENDING,
    "the managed service starts pending (background provisioning)",
  );

  const tmpl = await call<{ id: string; slug: string }>("create_template", {
    slug: "phase2-tmpl",
    displayName: "Phase2 Template",
    description: "A template created by the write-surface smoke",
    category: "database",
    icon: null,
  });
  assert(
    !tmpl.isError && tmpl.data.slug === "phase2-tmpl",
    "create_template creates a template",
  );

  const version = await call<{ version: string; spec?: unknown }>(
    "publish_template_version",
    {
      templateId: tmpl.data.id,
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
    "the version view curates the manifest spec out",
  );

  const credential = await call<{
    id: string;
    kind: string;
    payloadEncryptedB64?: unknown;
    payload?: unknown;
  }>("create_credential", {
    kind: "github",
    label: "Phase2 API Key",
    account: "phase2-account",
    authMethod: "api-key",
    payload: { kind: "api-key", token: "ghp_phase2_secret_value" },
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
}

let ok = true;
try {
  await main();
  console.log("mcp-phase2 smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
