// MCP host-cluster admin tools + double-gate: an admin-scope + admin-role
// token drives the DB-testable host-cluster surface - create (starts pending),
// get, update (rename), list (cross-tenant), list_nodes, list_events - and the
// curated view is asserted to drop EVERY secret + provider-internal column
// (kubeconfig / k3s join token / CF tunnel token+id / Tailscale OAuth secrets +
// client ids + tag / cluster-mesh group id / registry storage
// creds+host+bucket+endpoint). The bootstrap +
// install_addon + uninstall_addon + doctor tools reach Tailscale / the target
// cluster, so this smoke only asserts their scope gate (a write-scope token is
// refused) - execution rides the live walk. Also proves the role gate (admin-scope +
// non-admin-role refused). Reuses PLATFORM_TENANT_ID as the host cluster's
// tenant FK. Idempotent: cleans host clusters by slug prefix. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_ADMIN_ROLE,
  PLATFORM_TENANT_ID,
  PLATFORM_USER_ROLE,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  hostCluster,
  oauthAccessToken,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq, like } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const ADMIN_UID = "smoke-mcp-hc-admin-user";
const PLAIN_UID = "smoke-mcp-hc-plain-user";
const ADMIN_TOKEN = "smoke-mcp-hc-admin-token";
const WRITE_ADMIN_TOKEN = "smoke-mcp-hc-write-admin-token";
const ADMIN_SCOPE_PLAIN_TOKEN = "smoke-mcp-hc-admin-scope-plain-token";
const SLUG_PREFIX = "smoke-mcp-hc";

const SECRET_OR_INTERNAL_KEYS = [
  "kubeconfigEncryptedB64",
  "k3sJoinTokenEncryptedB64",
  "cfTunnelTokenEncryptedB64",
  "cfTunnelId",
  "clusterMeshGroupId",
  "tailscaleOauthClientId",
  "tailscaleOauthClientSecretEncryptedB64",
  "tailscaleOperatorOauthClientId",
  "tailscaleOperatorOauthClientSecretEncryptedB64",
  "tailscaleTag",
  "registryStorageCredsEncryptedB64",
  "registryStorageBucket",
  "registryStorageEndpoint",
  "registryHost",
] as const;

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(hostCluster).where(like(hostCluster.slug, `${SLUG_PREFIX}%`));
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
    .values({
      id,
      name: id,
      email: `${id}@x.test`,
      emailVerified: true,
      role,
    })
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
    "smoke-mcp-hc-admin-tokrow",
    ADMIN_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.admin,
    now,
  );
  await seedToken(
    "smoke-mcp-hc-write-admin-tokrow",
    WRITE_ADMIN_TOKEN,
    ADMIN_UID,
    MCP_SCOPES.write,
    now,
  );
  await seedToken(
    "smoke-mcp-hc-admin-scope-plain-tokrow",
    ADMIN_SCOPE_PLAIN_TOKEN,
    PLAIN_UID,
    MCP_SCOPES.admin,
    now,
  );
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

  const created = await call<Record<string, unknown> & { id: string }>(
    ADMIN_TOKEN,
    "create_host_cluster",
    { tenantId: PLATFORM_TENANT_ID, displayName: "Smoke MCP HC" },
  );
  assert(
    !created.isError && created.data.bootstrapState === "pending",
    "admin scope + admin role: create_host_cluster creates a pending host cluster",
  );
  const leaked = SECRET_OR_INTERNAL_KEYS.filter((k) => k in created.data);
  assert(
    leaked.length === 0,
    `the host cluster view drops every secret + provider-internal column (leaked: ${leaked.join(", ") || "none"})`,
  );
  const hostClusterId = created.data.id;

  const fetched = await call<{ id: string }>(ADMIN_TOKEN, "get_host_cluster", {
    hostClusterId,
  });
  assert(
    !fetched.isError && fetched.data.id === hostClusterId,
    "get_host_cluster returns the host cluster by id",
  );

  const renamed = await call<{ displayName: string }>(
    ADMIN_TOKEN,
    "update_host_cluster",
    { hostClusterId, displayName: "Smoke MCP HC Renamed" },
  );
  assert(
    !renamed.isError && renamed.data.displayName === "Smoke MCP HC Renamed",
    "update_host_cluster renames the host cluster",
  );

  const listed = await call<{ hostClusters: Array<{ id: string }> }>(
    ADMIN_TOKEN,
    "list_host_clusters",
    {},
  );
  assert(
    listed.data.hostClusters.some((h) => h.id === hostClusterId),
    "list_host_clusters includes the host cluster (cross-tenant admin view)",
  );

  const nodes = await call<{ nodes: unknown[] }>(
    ADMIN_TOKEN,
    "list_host_cluster_nodes",
    { hostClusterId },
  );
  assert(
    !nodes.isError && Array.isArray(nodes.data.nodes),
    "list_host_cluster_nodes returns a node list (empty for a pending cluster)",
  );

  const events = await call<{ events: unknown[] }>(
    ADMIN_TOKEN,
    "list_host_cluster_events",
    { hostClusterId },
  );
  assert(
    !events.isError && Array.isArray(events.data.events),
    "list_host_cluster_events returns an event list",
  );

  const roleGated = await call<{ error?: string }>(
    ADMIN_SCOPE_PLAIN_TOKEN,
    "create_host_cluster",
    { tenantId: PLATFORM_TENANT_ID, displayName: "Smoke MCP HC RoleGate" },
  );
  assert(
    roleGated.isError,
    "admin scope + NON-admin role: create_host_cluster refused (role gate)",
  );

  for (const liveTool of [
    "bootstrap_host_cluster",
    "install_addon",
    "uninstall_addon",
    "doctor_host_cluster",
  ]) {
    const gated = await call<{ error?: string }>(WRITE_ADMIN_TOKEN, liveTool, {
      hostClusterId,
      addonId: "x",
      kind: "longhorn",
    });
    assert(
      gated.isError,
      `write scope + admin role: ${liveTool} refused at the scope gate (not executed)`,
    );
  }
}

let ok = true;
try {
  await main();
  console.log("mcp-host-cluster-admin smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
