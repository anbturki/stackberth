// End-to-end smoke for the host-cluster admin routes. Drives
// the live console API + the live Tailscale API and verifies side effects.
//
// Required env (inject from a secret manager so creds aren't shell-history'd):
//
//   bun run apps/api/smoke/host-cluster.ts
//
//   ADMIN_BEARER_TOKEN  Better Auth bearer for a platform-admin user
//   TENANT_ID           an existing tenant.id under which to create the cluster
//   TAILSCALE_OAUTH_CLIENT_ID / _SECRET / TAILSCALE_TAILNET  (from the environment)
//   CONSOLE_API_BASE_URL  optional, defaults to http://localhost:3601
//
// Side effects:
//   - Creates one host_cluster row (soft-deleted at end).
//   - Issues one Tailscale OAuth client (best-effort revoked at end).
//   - Appends the cluster's tag to ACL tagOwners (NOT removed; idempotent).
// Requires the API process to be running.

import { createTailscaleClient } from "../../../packages/core/src/clients/tailscale/index";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}`);
    process.exit(78);
  }
  return value;
}

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";
const TOKEN = requireEnv("ADMIN_BEARER_TOKEN");
const TENANT_ID = requireEnv("TENANT_ID");
const TS_CLIENT_ID = requireEnv("TAILSCALE_OAUTH_CLIENT_ID");
const TS_CLIENT_SECRET = requireEnv("TAILSCALE_OAUTH_CLIENT_SECRET");
const TS_TAILNET = requireEnv("TAILSCALE_TAILNET");

const ts = createTailscaleClient({
  clientId: TS_CLIENT_ID,
  clientSecret: TS_CLIENT_SECRET,
  tailnet: TS_TAILNET,
});

async function api(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

type HostClusterResponse = {
  id: string;
  slug: string;
  tenantId: string;
  tailscaleTag: string;
  bootstrapState: "pending" | "ready" | "failed";
  bootstrapError: string | null;
  tailscaleOauthClientId: string | null;
  tailscaleOauthClientSecret?: string | null;
  kubeconfigAttachedAt: string | null;
};

async function main() {
  const slug = `smoke-${Date.now()}`;
  let createdId: string | null = null;
  let oauthClientId: string | null = null;

  try {
    console.log(`[1/9] POST /api/admin/host-clusters slug=${slug} ...`);
    const create = await api("POST", "/api/admin/host-clusters", {
      tenantId: TENANT_ID,
      slug,
      displayName: "Smoke Test",
      region: "smoke-region",
      provider: "smoke",
    });
    assert(
      create.status === 200,
      `expected 200, got ${create.status} ${JSON.stringify(create.json)}`,
    );
    const created = create.json as HostClusterResponse;
    createdId = created.id;
    assert(
      created.bootstrapState === "pending",
      `expected 'pending' after create, got ${created.bootstrapState}`,
    );
    assert(
      !("tailscaleOauthClientSecret" in created) ||
        created.tailscaleOauthClientSecret == null,
      "secret should not be returned from create (bootstrap is a separate step)",
    );
    assert(
      created.tailscaleTag.startsWith("tag:tenant-"),
      `tailscaleTag malformed: ${created.tailscaleTag}`,
    );
    console.log(`      id=${createdId} tag=${created.tailscaleTag} (pending)`);

    console.log(
      `[2/9] POST /api/admin/host-clusters/${createdId}/bootstrap ...`,
    );
    const boot = await api(
      "POST",
      `/api/admin/host-clusters/${createdId}/bootstrap`,
    );
    assert(
      boot.status === 200,
      `expected 200, got ${boot.status} ${JSON.stringify(boot.json)}`,
    );
    const booted = boot.json as HostClusterResponse;
    oauthClientId = booted.tailscaleOauthClientId;
    assert(
      booted.bootstrapState === "ready",
      `bootstrapState=${booted.bootstrapState} error=${booted.bootstrapError}`,
    );
    assert(
      typeof booted.tailscaleOauthClientSecret === "string" &&
        booted.tailscaleOauthClientSecret.length > 0,
      "tailscaleOauthClientSecret missing from bootstrap response",
    );
    assert(oauthClientId !== null, "tailscaleOauthClientId not persisted");
    console.log(`      bootstrap ok, oauthClientId=${oauthClientId}`);

    console.log(`[3/9] GET /api/admin/host-clusters/${createdId} ...`);
    const get = await api("GET", `/api/admin/host-clusters/${createdId}`);
    assert(get.status === 200, `expected 200, got ${get.status}`);
    const fetched = get.json as HostClusterResponse & Record<string, unknown>;
    assert(
      !("tailscaleOauthClientSecret" in fetched),
      "secret leaked into GET response",
    );
    assert(
      !("tailscaleOauthClientSecretEncryptedB64" in fetched),
      "encrypted column leaked into GET response",
    );
    assert(
      !("kubeconfigEncryptedB64" in fetched),
      "kubeconfig encrypted column leaked into GET response",
    );
    console.log("      response shape clean (no secrets)");

    console.log("[4/9] GET /api/admin/host-clusters (list) ...");
    const list = await api("GET", "/api/admin/host-clusters");
    assert(list.status === 200, `expected 200, got ${list.status}`);
    const rows = list.json as HostClusterResponse[];
    const found = rows.find((r) => r.id === createdId);
    assert(found !== undefined, "created row missing from list response");
    console.log(`      list returned ${rows.length} rows, ours present`);

    console.log(
      `[5/9] Verify OAuth client ${oauthClientId} exists in tailnet ...`,
    );
    const tsList = await ts.oauthClients.list();
    const tsHit = tsList.find((c) => c.id === oauthClientId);
    assert(
      tsHit !== undefined,
      `OAuth client ${oauthClientId} not present in tailnet`,
    );
    console.log(`      tailnet has ${tsList.length} clients, ours present`);

    console.log("[6/9] Verify tag present in ACL tagOwners ...");
    const acl = await ts.acl.get();
    assert(
      acl.content.includes(created.tailscaleTag),
      `tag ${created.tailscaleTag} not found in ACL content`,
    );
    console.log("      tag found in ACL content");

    console.log("[7/9] POST /:id/kubeconfig with dummy yaml ...");
    const kc = await api(
      "POST",
      `/api/admin/host-clusters/${createdId}/kubeconfig`,
      {
        kubeconfigYaml:
          "apiVersion: v1\nkind: Config\nclusters: []\nusers: []\ncontexts: []\n",
      },
    );
    assert(
      kc.status === 200,
      `expected 200, got ${kc.status} ${JSON.stringify(kc.json)}`,
    );
    const afterKc = kc.json as HostClusterResponse;
    assert(
      afterKc.kubeconfigAttachedAt !== null,
      "kubeconfigAttachedAt not set after attach",
    );
    console.log(`      kubeconfigAttachedAt=${afterKc.kubeconfigAttachedAt}`);

    console.log(`[8/9] DELETE /api/admin/host-clusters/${createdId} ...`);
    const del = await api("DELETE", `/api/admin/host-clusters/${createdId}`);
    assert(del.status === 200, `expected 200, got ${del.status}`);
    const afterDel = await api("GET", `/api/admin/host-clusters/${createdId}`);
    assert(
      afterDel.status === 404,
      `expected 404 after delete, got ${afterDel.status}`,
    );
    console.log("      soft-delete confirmed (404 on subsequent GET)");

    const revokeId = oauthClientId;
    console.log(`[9/9] Cleanup: revoke OAuth client ${revokeId} ...`);
    await ts.oauthClients.delete(revokeId);
    oauthClientId = null;
    console.log("      revoked");

    console.log("SMOKE OK");
  } catch (err) {
    console.error("SMOKE FAIL:", err instanceof Error ? err.message : err);
    if (oauthClientId) {
      console.warn(
        `Best-effort cleanup: revoking OAuth client ${oauthClientId}`,
      );
      await ts.oauthClients.delete(oauthClientId).catch((e) => {
        console.warn("  revoke failed:", e instanceof Error ? e.message : e);
      });
    }
    if (createdId) {
      console.warn(
        `Best-effort cleanup: soft-deleting host_cluster ${createdId}`,
      );
      await api("DELETE", `/api/admin/host-clusters/${createdId}`).catch(
        (e) => {
          console.warn("  delete failed:", e instanceof Error ? e.message : e);
        },
      );
    }
    process.exit(1);
  }
}

main();
