// MCP live walk: the full-feature e2e that exercises the network-dependent
// tools every other MCP smoke deliberately skips - get_service_status,
// get_service_logs (live pod tail), get_cluster (ArgoCD refresh), and
// list_github_repos (Octokit). Those hit a real cluster / Tailscale / GitHub App,
// so this smoke gates on live-infra env and exits 78 (skip) when it is absent -
// same requireEnv convention as device-auth.ts. Point it at the live console with
// a real admin OAuth bearer + real row ids to run the walk green.
//
// Env:
//   CONSOLE_API_BASE_URL  base url of the running console (default localhost:3601)
//   MCP_LIVE_ADMIN_TOKEN  a real OAuth access token with the stackberth:admin scope
//   MCP_LIVE_ORG_ID       organization the caller is a member of (the workspace)
//   MCP_LIVE_SERVICE_ID   a deployed service in that org (status + logs target)
//   MCP_LIVE_CLUSTER_ID   a cluster in that org (ArgoCD-refresh target)
//   MCP_LIVE_GH_INSTALL_ID  (optional) a GitHub App installation id -> list repos

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}`);
    process.exit(78);
  }
  return value;
}

const ADMIN_TOKEN = requireEnv("MCP_LIVE_ADMIN_TOKEN");
const ORG_ID = requireEnv("MCP_LIVE_ORG_ID");
const SERVICE_ID = requireEnv("MCP_LIVE_SERVICE_ID");
const CLUSTER_ID = requireEnv("MCP_LIVE_CLUSTER_ID");
const GH_INSTALL_ID = process.env.MCP_LIVE_GH_INSTALL_ID;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function call<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<{ data: T; isError: boolean }> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ADMIN_TOKEN}`,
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
  const who = await call<{ capabilities?: { admin?: boolean } }>("whoami", {});
  assert(
    !who.isError && who.data.capabilities?.admin === true,
    "whoami: the live token resolves to an admin-capable identity",
  );

  const select = await call("select_workspace", { organizationId: ORG_ID });
  assert(!select.isError, "select_workspace: the caller can activate the org");

  const status = await call<Record<string, unknown>>("get_service_status", {
    serviceId: SERVICE_ID,
  });
  assert(
    !status.isError && Object.keys(status.data).length > 0,
    "get_service_status: live k8s status returned for the deployed service",
  );

  const logs = await call<{ logs?: string }>("get_service_logs", {
    serviceId: SERVICE_ID,
  });
  assert(
    !logs.isError && typeof logs.data.logs === "string",
    "get_service_logs: live pod tail returned a bounded log snapshot",
  );

  const cluster = await call<{ id?: string }>("get_cluster", {
    clusterId: CLUSTER_ID,
  });
  assert(
    !cluster.isError && cluster.data.id === CLUSTER_ID,
    "get_cluster: ArgoCD-refreshed cluster returned by id",
  );

  if (GH_INSTALL_ID) {
    const repos = await call<{ repos?: unknown[] }>("list_github_repos", {
      installationId: GH_INSTALL_ID,
    });
    assert(
      !repos.isError && Array.isArray(repos.data.repos),
      "list_github_repos: Octokit returned the installation's repositories",
    );
  } else {
    console.log(
      "skip: MCP_LIVE_GH_INSTALL_ID unset - github repo walk skipped",
    );
  }
}

let ok = true;
try {
  await main();
  console.log("mcp-live-walk smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
}
process.exit(ok ? 0 : 1);
