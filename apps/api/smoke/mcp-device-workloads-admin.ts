// MCP device-auth + workloads admin tools + double-gate. Per the
// human-in-loop decision, approve/deny stay a console-only trust gate (Better
// Auth's deviceApprove is session-bound and an MCP caller has no session), so
// MCP exposes only: get_device_auth (read a pending request by user code +
// its bound cluster), inspect_workloads (cross-org deployment map), and
// set_resource_overrides (per-cluster CPU/mem). Each curated view is asserted
// to drop infra internals - the raw device_code / OAuth client id, the k8s
// namespace, and the cluster kubeconfig/namespace/vcluster refs. Both gate
// halves proven (admin-scope+non-admin-role and write-scope+admin-role refused).
// Reuses PLATFORM_TENANT_ID as the host cluster + org tenant. Idempotent.
// Needs DATABASE_URL.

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
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const ADMIN_UID = "smoke-mcp-dw-admin-user";
const PLAIN_UID = "smoke-mcp-dw-plain-user";
const ADMIN_TOKEN = "smoke-mcp-dw-admin-token";
const WRITE_ADMIN_TOKEN = "smoke-mcp-dw-write-admin-token";
const ADMIN_SCOPE_PLAIN_TOKEN = "smoke-mcp-dw-admin-scope-plain-token";
const OA = "smoke-mcp-dw-org";
const P = "smoke-mcp-dw-project";
const E = "smoke-mcp-dw-env";
const CL = "smoke-mcp-dw-cluster";
const HC = "smoke-mcp-dw-hostcluster";
const USER_CODE = "SMOKEMCPDW";

const db = getDb();

async function cleanup(): Promise<void> {
  await db
    .delete(deviceAuthIntent)
    .where(eq(deviceAuthIntent.userCode, USER_CODE));
  await db.delete(deviceCode).where(eq(deviceCode.userCode, USER_CODE));
  await db.delete(hostCluster).where(eq(hostCluster.id, HC));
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
    "smoke-mcp-dw-admin-tokrow",
    ADMIN_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.admin,
    now,
  );
  await seedToken(
    "smoke-mcp-dw-write-admin-tokrow",
    WRITE_ADMIN_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.write,
    now,
  );
  await seedToken(
    "smoke-mcp-dw-admin-scope-plain-tokrow",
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
      displayName: "DW Cluster",
      kind: "vcluster",
      hostNamespace: "smoke-dw-hostns",
      vclusterName: "smoke-dw-vc",
      status: "ready",
      kubeconfigSecretRef: "smoke-dw-kubeconfig-ref",
      securityTemplateRevision: "rev-1",
    })
    .onConflictDoNothing();
  await db
    .insert(hostCluster)
    .values({
      id: HC,
      tenantId: PLATFORM_TENANT_ID,
      slug: HC,
      displayName: "DW Host Cluster",
      region: "us-east-1",
      provider: "aws",
      tailscaleTag: "tag:smoke-dw",
    })
    .onConflictDoNothing();
  await db
    .insert(deviceCode)
    .values({
      id: "smoke-mcp-dw-devicecode",
      deviceCode: "smoke-mcp-dw-device-code-value",
      userCode: USER_CODE,
      expiresAt: new Date(now.getTime() + 600_000),
      status: "pending",
      clientId: "smoke-dw-client",
      scope: "read",
    })
    .onConflictDoNothing();
  await db
    .insert(deviceAuthIntent)
    .values({
      userCode: USER_CODE,
      hostClusterId: HC,
      requestedRole: "server",
      expiresAt: new Date(now.getTime() + 600_000),
    })
    .onConflictDoNothing();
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

  const da = await call<
    Record<string, unknown> & {
      userCode: string;
      status: string;
      boundCluster?: { id: string } | null;
    }
  >(ADMIN_TOKEN, "get_device_auth", { userCode: USER_CODE });
  assert(
    !da.isError &&
      da.data.userCode === USER_CODE &&
      da.data.status === "pending",
    "get_device_auth returns the pending request by user code",
  );
  assert(
    da.data.boundCluster?.id === HC,
    "get_device_auth resolves the bound host cluster",
  );
  assert(
    !("deviceCode" in da.data) &&
      !("clientId" in da.data) &&
      !("scope" in da.data),
    "get_device_auth drops the raw device code + OAuth client id/scope",
  );

  const wl = await call<{
    workloads: Array<Record<string, unknown> & { projectId: string }>;
  }>(ADMIN_TOKEN, "inspect_workloads", {});
  const mine = wl.data.workloads.find((w) => w.projectId === P);
  assert(
    !wl.isError && mine !== undefined,
    "inspect_workloads includes the seeded deployment",
  );
  assert(
    mine !== undefined && !("namespace" in mine),
    "inspect_workloads drops the raw k8s namespace",
  );

  const ro = await call<
    Record<string, unknown> & { id: string; resourceOverrides?: unknown }
  >(ADMIN_TOKEN, "set_resource_overrides", {
    clusterId: CL,
    resourceOverrides: { cpu: "500m", memory: "512Mi" },
  });
  assert(
    !ro.isError && ro.data.id === CL,
    "set_resource_overrides updates the cluster",
  );
  assert(
    !("hostNamespace" in ro.data) &&
      !("vclusterName" in ro.data) &&
      !("kubeconfigSecretRef" in ro.data) &&
      !("securityTemplateRevision" in ro.data),
    "the cluster view drops host namespace / vcluster / kubeconfig ref / security revision",
  );

  const roleGated = await call<{ error?: string }>(
    ADMIN_SCOPE_PLAIN_TOKEN,
    "inspect_workloads",
    {},
  );
  assert(
    roleGated.isError,
    "admin scope + NON-admin role: inspect_workloads refused (role gate)",
  );

  const scopeGated = await call<{ error?: string }>(
    WRITE_ADMIN_TOKEN,
    "inspect_workloads",
    {},
  );
  assert(
    scopeGated.isError,
    "write scope + admin role: inspect_workloads refused (scope gate)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-device-workloads-admin smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
