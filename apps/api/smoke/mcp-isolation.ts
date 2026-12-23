// MCP tenant isolation: two orgs, each with its own member + project, and
// a read token per user. Proves an org-A caller can never see or resolve org-B's
// data through the tool surface - membership list, workspace selection, list, and
// the critical read-by-id path (a workspace-scoped tool re-scopes every query to
// the resolved org, so a foreign id resolves to not-found, never a cross-tenant
// row). Also proves the selection self-heals: a dangling cross-tenant selection
// (member removed after selecting) resolves to no-workspace, never to the stale
// org, so it can't be used to reach another tenant's data. Idempotent: seeds by
// stable id, cleans by cascade. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  mcpWorkspaceSelection,
  member,
  oauthAccessToken,
  organization,
  project,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UA = "smoke-mcp-iso-user-a";
const UB = "smoke-mcp-iso-user-b";
const OA = "smoke-mcp-iso-org-a";
const OB = "smoke-mcp-iso-org-b";
const TOKEN_A = "smoke-mcp-iso-token-a";
const TOKEN_B = "smoke-mcp-iso-token-b";
const PA = "smoke-mcp-iso-project-a";
const PB = "smoke-mcp-iso-project-b";

const db = getDb();

async function cleanup(): Promise<void> {
  for (const uid of [UA, UB]) {
    await db
      .delete(mcpWorkspaceSelection)
      .where(eq(mcpWorkspaceSelection.userId, uid));
    await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, uid));
    await db.delete(member).where(eq(member.userId, uid));
  }
  await db.delete(project).where(eq(project.id, PA));
  await db.delete(project).where(eq(project.id, PB));
  await db.delete(organization).where(eq(organization.id, OA));
  await db.delete(organization).where(eq(organization.id, OB));
  await db.delete(user).where(eq(user.id, UA));
  await db.delete(user).where(eq(user.id, UB));
}

async function seedTenant(
  uid: string,
  org: string,
  token: string,
  tokRow: string,
  projectId: string,
  now: Date,
): Promise<void> {
  await db
    .insert(user)
    .values({
      id: uid,
      name: uid,
      email: `${uid}@x.test`,
      emailVerified: true,
      role: "user",
    })
    .onConflictDoNothing();
  await db
    .insert(organization)
    .values({
      id: org,
      name: org,
      slug: org,
      tenantId: PLATFORM_TENANT_ID,
      createdAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(member)
    .values({
      id: `${uid}-${org}`,
      userId: uid,
      organizationId: org,
      role: "member",
      createdAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(oauthAccessToken)
    .values({
      id: tokRow,
      accessToken: token,
      refreshToken: `${token}-refresh`,
      accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
      refreshTokenExpiresAt: new Date(now.getTime() + 86_400_000),
      clientId: null,
      userId: uid,
      scopes: MCP_SCOPES.read,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(project)
    .values({
      id: projectId,
      organizationId: org,
      slug: projectId,
      displayName: projectId,
      createdBy: uid,
    })
    .onConflictDoNothing();
}

async function seed(): Promise<void> {
  const now = new Date();
  await seedTenant(UA, OA, TOKEN_A, "smoke-mcp-iso-tokrow-a", PA, now);
  await seedTenant(UB, OB, TOKEN_B, "smoke-mcp-iso-tokrow-b", PB, now);
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function call<T>(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ data: T; isError: boolean }> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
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
  const text = body.result?.content?.[0]?.text ?? "{}";
  return {
    data: JSON.parse(text) as T,
    isError: body.result?.isError === true,
  };
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  const wsA = await call<{ workspaces: Array<{ organizationId: string }> }>(
    TOKEN_A,
    "list_workspaces",
    {},
  );
  const orgIdsA = wsA.data.workspaces.map((w) => w.organizationId);
  assert(
    orgIdsA.includes(OA) && !orgIdsA.includes(OB),
    "list_workspaces returns only the caller's own org, never another tenant's",
  );

  const crossSelect = await call<{ error?: string }>(
    TOKEN_A,
    "select_workspace",
    { organizationId: OB },
  );
  assert(
    crossSelect.isError,
    "select_workspace rejects a non-member org (cross-tenant)",
  );

  await call(TOKEN_A, "select_workspace", { organizationId: OA });
  const who = await call<{ workspace?: { organizationId?: string } }>(
    TOKEN_A,
    "whoami",
    {},
  );
  assert(
    who.data.workspace?.organizationId === OA,
    "whoami resolves only the caller's selected org",
  );

  const listA = await call<{ projects: Array<{ id: string }> }>(
    TOKEN_A,
    "list_projects",
    {},
  );
  const listAIds = listA.data.projects.map((p) => p.id);
  assert(
    listAIds.includes(PA) && !listAIds.includes(PB),
    "list_projects returns the caller's project, never the other tenant's",
  );

  const ownRead = await call<{ project?: { id: string } }>(
    TOKEN_A,
    "get_project",
    { projectId: PA },
  );
  assert(
    !ownRead.isError && ownRead.data.project?.id === PA,
    "get_project reads the caller's own project by id",
  );

  const crossRead = await call<Record<string, unknown>>(
    TOKEN_A,
    "get_project",
    { projectId: PB },
  );
  assert(
    crossRead.isError &&
      !("project" in crossRead.data) &&
      !JSON.stringify(crossRead.data).includes(PB),
    "get_project on another tenant's project id is not-found - no cross-tenant row, no id echo",
  );

  const crossSelectB = await call<{ error?: string }>(
    TOKEN_B,
    "select_workspace",
    { organizationId: OA },
  );
  assert(
    crossSelectB.isError,
    "the symmetric direction holds: org-B's token cannot select org-A",
  );

  await db
    .insert(mcpWorkspaceSelection)
    .values({ userId: UA, organizationId: OB })
    .onConflictDoUpdate({
      target: mcpWorkspaceSelection.userId,
      set: { organizationId: OB },
    });
  const staleList = await call<Record<string, unknown>>(
    TOKEN_A,
    "list_projects",
    {},
  );
  const staleJson = JSON.stringify(staleList.data);
  assert(
    staleList.isError && !staleJson.includes(PB) && !staleJson.includes(OB),
    "a dangling cross-tenant selection self-heals to no-workspace - never resolves to the stale org's data",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-isolation smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
