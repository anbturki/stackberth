// Admin surface transcript: one admin token
// (admin scope + platform-admin role), one session. Walks the DB-testable
// admin path end to end across all three admin areas - create two tenants and
// see BOTH in list_tenants (the cross-tenant admin view), place a host cluster
// under one tenant, bind a device-auth request to that same cluster and resolve
// it by user code, then inspect the cross-org workload map and set a cluster's
// resource overrides - proving the admin tools compose in one session. The
// isolation half: an admin-scope token whose user carries the NON-admin role is
// refused across a representative tool from each area (tenants / host clusters /
// workloads), proving the role gate holds surface-wide, not per-tool. Per-tool
// scope-refusal + curated-view checks live in the sub-smokes; this is the
// integration walk. The live-network admin tools (tenant sync/probe, host
// bootstrap/addon/doctor) are exercised in the live walk. Idempotent: seeds by stable
// id / slug prefix, cleans children-first by cascade. Needs DATABASE_URL +
// STACKBERTH_CREDENTIALS_ENC_KEY (tenant keyring provisioning on create).

import {
  MCP_SCOPES,
  PLATFORM_ADMIN_ROLE,
  PLATFORM_TENANT_ID,
  PLATFORM_USER_ROLE,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  cluster,
  deviceAuthIntent,
  deviceCode,
  environment,
  hostCluster,
  oauthAccessToken,
  organization,
  project,
  tenant,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq, like } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const ADMIN_UID = "smoke-mcp-p3-admin-user";
const PLAIN_UID = "smoke-mcp-p3-plain-user";
const ADMIN_TOKEN = "smoke-mcp-p3-admin-token";
const ADMIN_SCOPE_PLAIN_TOKEN = "smoke-mcp-p3-admin-scope-plain-token";
const SLUG_PREFIX = "smoke-mcp-p3";
const OA = "smoke-mcp-p3-org";
const P = "smoke-mcp-p3-project";
const E = "smoke-mcp-p3-env";
const CL = "smoke-mcp-p3-cluster";
const USER_CODE = "SMOKEMCPP3";

const EXPECTED_TOOL_COUNT = 104;

const db = getDb();

async function cleanup(): Promise<void> {
  await db
    .delete(deviceAuthIntent)
    .where(eq(deviceAuthIntent.userCode, USER_CODE));
  await db.delete(deviceCode).where(eq(deviceCode.userCode, USER_CODE));
  await db.delete(hostCluster).where(like(hostCluster.slug, `${SLUG_PREFIX}%`));
  await db.delete(tenant).where(like(tenant.slug, `${SLUG_PREFIX}%`));
  await db.delete(cluster).where(eq(cluster.id, CL));
  await db.delete(environment).where(eq(environment.id, E));
  await db.delete(project).where(eq(project.id, P));
  await db.delete(organization).where(eq(organization.id, OA));
  await db
    .delete(oauthAccessToken)
    .where(eq(oauthAccessToken.userId, ADMIN_UID));
  await db
    .delete(oauthAccessToken)
    .where(eq(oauthAccessToken.userId, PLAIN_UID));
  await db.delete(user).where(eq(user.id, ADMIN_UID));
  await db.delete(user).where(eq(user.id, PLAIN_UID));
}

async function seedUser(
  id: string,
  role: typeof PLATFORM_ADMIN_ROLE | typeof PLATFORM_USER_ROLE,
): Promise<void> {
  await db
    .insert(user)
    .values({ id, name: id, email: `${id}@x.test`, emailVerified: true, role })
    .onConflictDoNothing();
}

async function seedToken(
  id: string,
  token: string,
  userId: string,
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
      userId,
      scopes,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

async function seed(): Promise<void> {
  const now = new Date();
  await seedUser(ADMIN_UID, PLATFORM_ADMIN_ROLE);
  await seedUser(PLAIN_UID, PLATFORM_USER_ROLE);
  await seedToken(
    "smoke-mcp-p3-admin-tokrow",
    ADMIN_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.admin,
    now,
  );
  await seedToken(
    "smoke-mcp-p3-admin-scope-plain-tokrow",
    ADMIN_SCOPE_PLAIN_TOKEN,
    PLAIN_UID,
    MCP_SCOPES.admin,
    now,
  );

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
    .insert(project)
    .values({
      id: P,
      organizationId: OA,
      slug: P,
      displayName: P,
      createdBy: ADMIN_UID,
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
  await db
    .insert(cluster)
    .values({
      id: CL,
      organizationId: OA,
      slug: CL,
      displayName: "P3 Cluster",
      kind: "vcluster",
      hostNamespace: "smoke-p3-hostns",
      vclusterName: "smoke-p3-vc",
      status: "ready",
      kubeconfigSecretRef: "smoke-p3-kubeconfig-ref",
      securityTemplateRevision: "rev-1",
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
  result?: {
    isError?: boolean;
    tools?: Array<{ name: string }>;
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

  const tools = (await rpc(ADMIN_TOKEN, "tools/list", {})).result?.tools ?? [];
  assert(
    tools.length === EXPECTED_TOOL_COUNT,
    `tools/list advertises the full surface (${EXPECTED_TOOL_COUNT} tools)`,
  );

  const alpha = await call<{ id: string; slug: string }>(
    ADMIN_TOKEN,
    "create_tenant",
    { displayName: "Smoke MCP P3 Alpha" },
  );
  assert(
    !alpha.isError && alpha.data.slug === `${SLUG_PREFIX}-alpha`,
    "create_tenant creates the alpha tenant",
  );
  const beta = await call<{ id: string; slug: string }>(
    ADMIN_TOKEN,
    "create_tenant",
    { displayName: "Smoke MCP P3 Beta" },
  );
  assert(
    !beta.isError && beta.data.slug === `${SLUG_PREFIX}-beta`,
    "create_tenant creates the beta tenant",
  );

  const listedTenants = await call<{ tenants: Array<{ id: string }> }>(
    ADMIN_TOKEN,
    "list_tenants",
    {},
  );
  assert(
    listedTenants.data.tenants.some((t) => t.id === alpha.data.id) &&
      listedTenants.data.tenants.some((t) => t.id === beta.data.id),
    "list_tenants returns BOTH tenants (cross-tenant admin view)",
  );

  const fetchedTenant = await call<{ id: string }>(ADMIN_TOKEN, "get_tenant", {
    tenantId: alpha.data.id,
  });
  assert(
    !fetchedTenant.isError && fetchedTenant.data.id === alpha.data.id,
    "get_tenant returns the alpha tenant by id",
  );
  const renamedTenant = await call<{ displayName: string }>(
    ADMIN_TOKEN,
    "update_tenant",
    { tenantId: alpha.data.id, displayName: "Smoke MCP P3 Alpha Renamed" },
  );
  assert(
    !renamedTenant.isError &&
      renamedTenant.data.displayName === "Smoke MCP P3 Alpha Renamed",
    "update_tenant renames the alpha tenant",
  );

  const hc = await call<Record<string, unknown> & { id: string }>(
    ADMIN_TOKEN,
    "create_host_cluster",
    { tenantId: alpha.data.id, displayName: "Smoke MCP P3 HC" },
  );
  assert(
    !hc.isError && hc.data.bootstrapState === "pending",
    "create_host_cluster places a pending host cluster under the alpha tenant",
  );
  const hostClusterId = hc.data.id;

  const fetchedHc = await call<{ id: string; tenantId: string }>(
    ADMIN_TOKEN,
    "get_host_cluster",
    { hostClusterId },
  );
  assert(
    !fetchedHc.isError &&
      fetchedHc.data.id === hostClusterId &&
      fetchedHc.data.tenantId === alpha.data.id,
    "get_host_cluster resolves it and its tenant binding",
  );
  const listedHc = await call<{ hostClusters: Array<{ id: string }> }>(
    ADMIN_TOKEN,
    "list_host_clusters",
    {},
  );
  assert(
    listedHc.data.hostClusters.some((h) => h.id === hostClusterId),
    "list_host_clusters includes the new host cluster (cross-tenant admin view)",
  );

  const now = new Date();
  await db
    .insert(deviceCode)
    .values({
      id: "smoke-mcp-p3-devicecode",
      deviceCode: "smoke-mcp-p3-device-code-value",
      userCode: USER_CODE,
      expiresAt: new Date(now.getTime() + 600_000),
      status: "pending",
      clientId: "smoke-p3-client",
      scope: "read",
    })
    .onConflictDoNothing();
  await db
    .insert(deviceAuthIntent)
    .values({
      userCode: USER_CODE,
      hostClusterId,
      requestedRole: "server",
      expiresAt: new Date(now.getTime() + 600_000),
    })
    .onConflictDoNothing();

  const da = await call<{
    userCode: string;
    status: string;
    boundCluster?: { id: string } | null;
  }>(ADMIN_TOKEN, "get_device_auth", { userCode: USER_CODE });
  assert(
    !da.isError &&
      da.data.status === "pending" &&
      da.data.boundCluster?.id === hostClusterId,
    "get_device_auth resolves the request bound to the host cluster we just created",
  );

  const wl = await call<{ workloads: Array<{ projectId: string }> }>(
    ADMIN_TOKEN,
    "inspect_workloads",
    {},
  );
  assert(
    !wl.isError && wl.data.workloads.some((w) => w.projectId === P),
    "inspect_workloads returns the cross-org workload map including the seeded project",
  );

  const ro = await call<{ id: string }>(ADMIN_TOKEN, "set_resource_overrides", {
    clusterId: CL,
    resourceOverrides: { cpu: "500m", memory: "512Mi" },
  });
  assert(
    !ro.isError && ro.data.id === CL,
    "set_resource_overrides updates the seeded cluster",
  );

  for (const [tool, args] of [
    ["list_tenants", {}],
    ["list_host_clusters", {}],
    ["inspect_workloads", {}],
  ] as const) {
    const gated = await call<{ error?: string }>(
      ADMIN_SCOPE_PLAIN_TOKEN,
      tool,
      args,
    );
    assert(
      gated.isError,
      `admin scope + NON-admin role: ${tool} refused (role gate holds surface-wide)`,
    );
  }
}

let ok = true;
try {
  await main();
  console.log("mcp-phase3 smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
