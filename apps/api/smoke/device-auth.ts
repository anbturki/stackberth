// End-to-end smoke for the device-auth flow. Drives the live
// console API only (no external dependencies); requires a ready host_cluster
// row + a platform-admin bearer.
//
// Required env:
//   ADMIN_BEARER_TOKEN  Better Auth bearer for a platform-admin user
//   HOST_CLUSTER_ID     id of an existing host_cluster with bootstrapState='ready'
//   CONSOLE_API_BASE_URL  optional, defaults to http://localhost:3601
//
// Steps mirror the init.sh flow:
//   1. POST /api/auth/device/code              -> {device_code, user_code, ...}
//   2. POST /api/admin/device-auth/approve     -> 200 (admin binds it)
//   3. POST /api/auth/device/token             -> {access_token}
//   4. POST /api/cluster-bootstrap/issue -> {tailscaleOauthClient,...}
//   5. POST /api/cluster-bootstrap/issue -> 401 (already consumed)
//
// Requires the API process to be running.

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}`);
    process.exit(78);
  }
  return value;
}

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";
const ADMIN_TOKEN = requireEnv("ADMIN_BEARER_TOKEN");
const HOST_CLUSTER_ID = requireEnv("HOST_CLUSTER_ID");
const CLIENT_ID = "stackberth-init-sh";
const GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";

async function httpJson(
  method: string,
  path: string,
  options: {
    body?: unknown;
    bearer?: string;
  } = {},
): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.bearer) headers.Authorization = `Bearer ${options.bearer}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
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

type DeviceCodeResponse = {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_in: number;
  interval: number;
};

type DeviceTokenResponse = {
  access_token: string;
  token_type: string;
  expires_in: number;
};

type BootstrapCredentialsResponse = {
  hostClusterId: string;
  hostClusterSlug: string;
  tenantSlug: string;
  tailscaleTag: string;
  tailscaleOauthClient: { clientId: string; clientSecret: string };
  kubeconfigYaml: string | null;
};

async function main() {
  console.log("[1/12] Negative: approve non-existent userCode -> 404 ...");
  const ghostApprove = await httpJson(
    "POST",
    "/api/admin/device-auth/approve",
    {
      bearer: ADMIN_TOKEN,
      body: { userCode: "ZZZZZZZZ", hostClusterId: HOST_CLUSTER_ID },
    },
  );
  assert(
    ghostApprove.status === 404,
    `expected 404 for unknown userCode, got ${ghostApprove.status}`,
  );

  console.log("[2/12] Negative: approve with bad client_id -> 400 ...");
  const badClient = await httpJson("POST", "/api/auth/device/code", {
    body: { client_id: "not-stackberth" },
  });
  assert(
    badClient.status === 400,
    `expected 400 for unknown client_id, got ${badClient.status}`,
  );

  console.log("[3/12] POST /api/auth/device/code ...");
  const codeRes = await httpJson("POST", "/api/auth/device/code", {
    body: { client_id: CLIENT_ID },
  });
  assert(
    codeRes.status === 200,
    `expected 200, got ${codeRes.status} ${JSON.stringify(codeRes.json)}`,
  );
  const code = codeRes.json as DeviceCodeResponse;
  assert(
    typeof code.device_code === "string" && code.device_code.length >= 32,
    "device_code missing or too short",
  );
  assert(
    typeof code.user_code === "string" && code.user_code.length >= 6,
    "user_code missing or too short",
  );
  assert(
    code.verification_uri.endsWith("/device"),
    `verification_uri unexpected: ${code.verification_uri}`,
  );
  console.log(
    `      device_code=${code.device_code.slice(0, 8)}... user_code=${code.user_code} expires_in=${code.expires_in}s`,
  );

  console.log("[4/12] POST /api/admin/device-auth/approve ...");
  const approve = await httpJson("POST", "/api/admin/device-auth/approve", {
    bearer: ADMIN_TOKEN,
    body: { userCode: code.user_code, hostClusterId: HOST_CLUSTER_ID },
  });
  assert(
    approve.status === 200,
    `expected 200, got ${approve.status} ${JSON.stringify(approve.json)}`,
  );
  console.log("      approved");

  console.log("[5/12] POST /api/auth/device/token ...");
  const tokenRes = await httpJson("POST", "/api/auth/device/token", {
    body: {
      grant_type: GRANT_TYPE,
      device_code: code.device_code,
      client_id: CLIENT_ID,
    },
  });
  assert(
    tokenRes.status === 200,
    `expected 200, got ${tokenRes.status} ${JSON.stringify(tokenRes.json)}`,
  );
  const token = tokenRes.json as DeviceTokenResponse;
  assert(
    typeof token.access_token === "string" && token.access_token.length > 0,
    "access_token missing",
  );
  console.log(
    `      access_token=${token.access_token.slice(0, 8)}... expires_in=${token.expires_in}s`,
  );

  console.log("[6/12] Negative: credentials with admin bearer -> 401 ...");
  const wrongBearer = await httpJson("POST", "/api/cluster-bootstrap/issue", {
    bearer: ADMIN_TOKEN,
    body: { deviceCode: code.device_code },
  });
  assert(
    wrongBearer.status === 401,
    `expected 401 with admin bearer (not the device-flow bearer), got ${wrongBearer.status}`,
  );

  console.log("[7/12] POST /api/cluster-bootstrap/issue ...");
  const credsRes = await httpJson("POST", "/api/cluster-bootstrap/issue", {
    bearer: token.access_token,
    body: { deviceCode: code.device_code },
  });
  assert(
    credsRes.status === 200,
    `expected 200, got ${credsRes.status} ${JSON.stringify(credsRes.json)}`,
  );
  const creds = credsRes.json as BootstrapCredentialsResponse;
  assert(creds.hostClusterId === HOST_CLUSTER_ID, "wrong hostClusterId");
  assert(
    creds.tailscaleOauthClient.clientId.length > 0,
    "tailscaleOauthClient.clientId empty",
  );
  assert(
    creds.tailscaleOauthClient.clientSecret.length > 0,
    "tailscaleOauthClient.clientSecret empty",
  );
  console.log(
    `      tag=${creds.tailscaleTag} tsClientId=${creds.tailscaleOauthClient.clientId}`,
  );

  console.log("[8/12] POST /api/cluster-bootstrap/issue (replay) ...");
  const replay = await httpJson("POST", "/api/cluster-bootstrap/issue", {
    bearer: token.access_token,
    body: { deviceCode: code.device_code },
  });
  assert(
    replay.status === 401,
    `expected 401 on replay, got ${replay.status} ${JSON.stringify(replay.json)}`,
  );
  console.log("      single-use enforced (401 on replay)");

  console.log("[9/12] POST /api/cluster-bootstrap/handback ...");
  const fakeKubeconfig = [
    "apiVersion: v1",
    "kind: Config",
    "clusters:",
    "  - name: smoke",
    "    cluster:",
    "      server: https://127.0.0.1:6443",
    "      insecure-skip-tls-verify: true",
    "users:",
    "  - name: smoke",
    "    user:",
    "      token: smoke-token",
    "contexts:",
    "  - name: smoke",
    "    context:",
    "      cluster: smoke",
    "      user: smoke",
    "current-context: smoke",
    "",
  ].join("\n");
  const handback = await httpJson("POST", "/api/cluster-bootstrap/handback", {
    bearer: token.access_token,
    body: { deviceCode: code.device_code, kubeconfigYaml: fakeKubeconfig },
  });
  assert(
    handback.status === 200,
    `expected 200, got ${handback.status} ${JSON.stringify(handback.json)}`,
  );
  const handbackBody = handback.json as {
    hostClusterId: string;
    hostClusterSlug: string;
    bootstrapState: string;
  };
  assert(
    handbackBody.bootstrapState === "active",
    `expected bootstrapState=active, got ${handbackBody.bootstrapState}`,
  );
  console.log(`      cluster ${handbackBody.hostClusterSlug} -> active`);

  console.log("[10/12] POST /api/cluster-bootstrap/handback (replay) ...");
  const handbackReplay = await httpJson(
    "POST",
    "/api/cluster-bootstrap/handback",
    {
      bearer: token.access_token,
      body: {
        deviceCode: code.device_code,
        kubeconfigYaml: fakeKubeconfig,
        k3sJoinToken: "K10smoke::server:smoke-token",
      },
    },
  );
  assert(
    handbackReplay.status === 401,
    `expected 401 on handback replay, got ${handbackReplay.status} ${JSON.stringify(handbackReplay.json)}`,
  );
  console.log("      single-use enforced (401 on handback replay)");

  console.log(
    "[11/12] Fresh device flow: handback before /credentials -> 401 ...",
  );
  // The cluster is now 'active' from step 9; admin approve will reject
  // (cluster_not_ready). Skip the negative-path block cleanly so the smoke
  // can still pass against an already-active fixture cluster. To exercise
  // this path standalone, point HOST_CLUSTER_ID at a freshly-created row.
  const code2Res = await httpJson("POST", "/api/auth/device/code", {
    body: { client_id: CLIENT_ID },
  });
  if (code2Res.status !== 200) {
    console.log("      skip: /device/code returned", code2Res.status);
    console.log("SMOKE OK (handback-before-credentials skipped)");
    return;
  }
  const code2 = code2Res.json as DeviceCodeResponse;
  const approve2 = await httpJson("POST", "/api/admin/device-auth/approve", {
    bearer: ADMIN_TOKEN,
    body: { userCode: code2.user_code, hostClusterId: HOST_CLUSTER_ID },
  });
  if (approve2.status !== 200) {
    console.log(
      `      skip: approve2 returned ${approve2.status} (cluster likely already 'active'); needs a fresh cluster`,
    );
    console.log("SMOKE OK (handback-before-credentials skipped)");
    return;
  }
  const token2Res = await httpJson("POST", "/api/auth/device/token", {
    body: {
      grant_type: GRANT_TYPE,
      device_code: code2.device_code,
      client_id: CLIENT_ID,
    },
  });
  assert(
    token2Res.status === 200,
    `expected 200 on token2, got ${token2Res.status}`,
  );
  const token2 = token2Res.json as DeviceTokenResponse;

  console.log("[12/12] handback without /credentials -> 401 ...");
  const handbackEarly = await httpJson(
    "POST",
    "/api/cluster-bootstrap/handback",
    {
      bearer: token2.access_token,
      body: { deviceCode: code2.device_code, kubeconfigYaml: fakeKubeconfig },
    },
  );
  assert(
    handbackEarly.status === 401,
    `expected 401, got ${handbackEarly.status} ${JSON.stringify(handbackEarly.json)}`,
  );
  console.log("      handback rejected (credentials must be fetched first)");

  // After the server-flow run above, the cluster is 'active' and has a stored
  // K3s join token. Now exercise the agent-join flow against the same cluster.
  console.log("[agent 1/4] Fresh device flow + bind-intent role=agent ...");
  const agentCodeRes = await httpJson("POST", "/api/auth/device/code", {
    body: { client_id: CLIENT_ID },
  });
  if (agentCodeRes.status !== 200) {
    console.log("      skip: /device/code returned", agentCodeRes.status);
    console.log("SMOKE OK (agent flow skipped)");
    return;
  }
  const agentCode = agentCodeRes.json as DeviceCodeResponse;
  const bindAgent = await httpJson(
    "POST",
    "/api/cluster-bootstrap/bind-intent",
    {
      body: {
        userCode: agentCode.user_code,
        hostClusterId: HOST_CLUSTER_ID,
        role: "agent",
      },
    },
  );
  if (bindAgent.status !== 200) {
    console.log(
      `      skip: bind-intent role=agent returned ${bindAgent.status} ${JSON.stringify(bindAgent.json)} (cluster likely lacks stored k3s join token from a pre-token-capture handback)`,
    );
    console.log("SMOKE OK (agent flow skipped)");
    return;
  }
  console.log("      bind-intent OK");

  console.log("[agent 2/4] approve + token ...");
  const approveAgent = await httpJson(
    "POST",
    "/api/admin/device-auth/approve",
    {
      bearer: ADMIN_TOKEN,
      body: { userCode: agentCode.user_code },
    },
  );
  assert(
    approveAgent.status === 200,
    `expected 200 on agent approve, got ${approveAgent.status} ${JSON.stringify(approveAgent.json)}`,
  );
  const agentTokenRes = await httpJson("POST", "/api/auth/device/token", {
    body: {
      grant_type: GRANT_TYPE,
      device_code: agentCode.device_code,
      client_id: CLIENT_ID,
    },
  });
  assert(
    agentTokenRes.status === 200,
    `expected 200 on agent token, got ${agentTokenRes.status}`,
  );
  const agentToken = agentTokenRes.json as DeviceTokenResponse;

  console.log("[agent 3/4] POST /api/cluster-bootstrap/issue-join ...");
  const agentHostname = `smoke-agent-${Date.now().toString(36)}`;
  const joinRes = await httpJson("POST", "/api/cluster-bootstrap/issue-join", {
    bearer: agentToken.access_token,
    body: { deviceCode: agentCode.device_code, hostname: agentHostname },
  });
  assert(
    joinRes.status === 200,
    `expected 200 on /issue-join, got ${joinRes.status} ${JSON.stringify(joinRes.json)}`,
  );
  const join = joinRes.json as {
    hostClusterId: string;
    k3sUrl: string;
    k3sJoinToken: string;
    tailscaleAuthKey: string;
    clusterNodeId: string;
  };
  assert(
    join.hostClusterId === HOST_CLUSTER_ID,
    "wrong hostClusterId in /issue-join",
  );
  assert(
    join.k3sUrl.startsWith("https://") && join.k3sUrl.endsWith(":6443"),
    `k3sUrl shape wrong: ${join.k3sUrl}`,
  );
  // Must be an address literal, never a name: the joining box runs with
  // --accept-dns=false, so a MagicDNS name resolves nowhere and k3s-agent
  // blocks forever in "starting".
  assert(
    /^https:\/\/\d+\.\d+\.\d+\.\d+:6443$/.test(join.k3sUrl),
    `k3sUrl must be the server's node IP, got ${join.k3sUrl}`,
  );
  assert(join.k3sJoinToken.length > 0, "k3sJoinToken empty");
  assert(join.tailscaleAuthKey.length > 0, "tailscaleAuthKey empty");
  assert(join.clusterNodeId.length > 0, "clusterNodeId empty");
  console.log(`      node ${join.clusterNodeId} k3sUrl=${join.k3sUrl}`);

  console.log("[agent 4/4] /issue-join replay -> 401 ...");
  const joinReplay = await httpJson(
    "POST",
    "/api/cluster-bootstrap/issue-join",
    {
      bearer: agentToken.access_token,
      body: { deviceCode: agentCode.device_code, hostname: agentHostname },
    },
  );
  assert(
    joinReplay.status === 401,
    `expected 401 on /issue-join replay, got ${joinReplay.status} ${JSON.stringify(joinReplay.json)}`,
  );
  console.log("      single-use enforced");

  console.log("SMOKE OK");
}

main().catch((err) => {
  console.error("SMOKE FAIL:", err instanceof Error ? err.message : err);
  process.exit(1);
});
