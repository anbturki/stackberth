// Offline smoke for the Cloudflare Tunnel reach adapter. Pins the parts
// verifiable without a live CF account or cluster: the cfd_tunnel client emits
// the exact CF API method/path/body validated against the docs, the
// create-or-adopt decision binds only a tunnel that is this cluster's and
// remotely managed, and the in-cluster cloudflared manifests carry the pinned
// image + token wiring. The live data path (user -> CF edge -> connector ->
// app) needs a real CF Zero Trust account + a test cluster and is NOT covered
// here. Pure, no env gate.

import type { CloudflareClient } from "@aliturki/stackberth-core/clients";
import { cloudflare, k8s } from "@aliturki/stackberth-core/clients";
import type {
  V1Deployment,
  V1Namespace,
  V1Secret,
} from "@kubernetes/client-node";
import {
  resolveHostClusterTunnel,
  TUNNEL_ORIGIN,
  type TunnelOwnerLookup,
} from "../src/services/host-cluster-tunnel.service";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

async function expectThrow(
  run: () => Promise<unknown>,
  msg: string,
): Promise<unknown> {
  try {
    await run();
  } catch (err) {
    return err;
  }
  console.error(`FAIL: ${msg}`);
  throw new Error(msg);
}

type RecordedCall = { method: string; path: string; body?: unknown };
type Responder = (call: RecordedCall) => unknown;

// Fake CloudflareClient that records calls and answers through a responder, so
// the cfd_tunnel functions run their real path/body construction with no
// network. The responder may throw, which is how the create-conflict paths and
// the plain-failure paths are driven.
function recorder(respond: Responder): {
  client: CloudflareClient;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const client: CloudflareClient = {
    async request<T>(
      path: string,
      init?: { method?: string; body?: unknown },
    ): Promise<T> {
      const call = {
        method: init?.method ?? "GET",
        path,
        body: init?.body,
      };
      calls.push(call);
      return respond(call) as T;
    },
  };
  return { client, calls };
}

const ACCOUNT = "acct123";
const TUNNEL_ID = "tun-abc-123";
const CLUSTER = { id: "hc0000000000000000000001", slug: "smoke" };
const OTHER_CLUSTER_ID = "hc0000000000000000000002";
const ADOPTED_ID = "tun-existing-1";
const CREATED_ID = "tun-created-1";
const NEAR_MISS_ID = "tun-near-miss-1";
const noOwner: TunnelOwnerLookup = async () => null;
const ownedByOtherCluster: TunnelOwnerLookup = async () => ({
  id: OTHER_CLUSTER_ID,
});

function listedName(path: string): string {
  return new URLSearchParams(path.split("?")[1] ?? "").get("name") ?? "";
}

// A tunnel the console is allowed to bind to: exactly the requested name, and
// remotely managed.
function adoptable(path: string): cloudflare.CfdTunnel {
  return {
    id: ADOPTED_ID,
    name: listedName(path),
    config_src: cloudflare.CFD_TUNNEL_CONFIG_SRC.cloudflare,
  };
}

// Same name plus a suffix: what a sibling cluster's tunnel looks like in the
// list response.
function nearMiss(path: string): cloudflare.CfdTunnel {
  return {
    id: NEAR_MISS_ID,
    name: `${listedName(path)}-2`,
    config_src: cloudflare.CFD_TUNNEL_CONFIG_SRC.cloudflare,
  };
}

function createdTunnel(): cloudflare.CfdTunnel {
  return { id: CREATED_ID, name: "n" };
}

// The shape CF returns when a create is rejected as a duplicate name: a 409
// whose envelope carries error code 1013, and the same envelope delivered as
// HTTP 200 + success:false (v4 reports failures both ways).
const duplicateNameErrors = [
  new cloudflare.CloudflareHttpError(
    409,
    "POST",
    "/accounts/x/cfd_tunnel",
    '{"success":false,"errors":[{"code":1013,"message":"You already have a tunnel with this name."}]}',
  ),
  new cloudflare.CloudflareApiFailureError("POST", "/accounts/x/cfd_tunnel", [
    { code: 1013, message: "You already have a tunnel with this name." },
  ]),
];

async function main() {
  console.log("[1] createCfdTunnel -> POST /accounts/{id}/cfd_tunnel ...");
  {
    const { client, calls } = recorder(() => ({ id: TUNNEL_ID, name: "n" }));
    await cloudflare.createCfdTunnel(client, ACCOUNT, "stackberth-host-smoke");
    assert(calls.length === 1, "one call expected");
    assert(calls[0].method === "POST", `want POST, got ${calls[0].method}`);
    assert(
      calls[0].path === `/accounts/${ACCOUNT}/cfd_tunnel`,
      `bad path: ${calls[0].path}`,
    );
    const body = calls[0].body as { name: string; config_src: string };
    assert(body.name === "stackberth-host-smoke", "name must be passed");
    assert(
      body.config_src === cloudflare.CFD_TUNNEL_CONFIG_SRC.cloudflare,
      `remote-managed requires config_src=cloudflare, got ${body.config_src}`,
    );
  }

  console.log("[2] getCfdTunnelToken -> GET .../token ...");
  {
    const { client, calls } = recorder(() => "tok-xyz");
    const token = await cloudflare.getCfdTunnelToken(
      client,
      ACCOUNT,
      TUNNEL_ID,
    );
    assert(token === "tok-xyz", "token returned raw");
    assert(calls[0].method === "GET", "token fetch is GET");
    assert(
      calls[0].path === `/accounts/${ACCOUNT}/cfd_tunnel/${TUNNEL_ID}/token`,
      `bad token path: ${calls[0].path}`,
    );
  }

  console.log("[3] putCfdTunnelConfiguration -> PUT .../configurations ...");
  {
    const { client, calls } = recorder(() => ({}));
    await cloudflare.putCfdTunnelConfiguration(client, ACCOUNT, TUNNEL_ID, {
      ingress: [{ service: "https://origin:443" }],
    });
    assert(calls[0].method === "PUT", "config update is PUT");
    assert(
      calls[0].path ===
        `/accounts/${ACCOUNT}/cfd_tunnel/${TUNNEL_ID}/configurations`,
      `bad config path: ${calls[0].path}`,
    );
    const body = calls[0].body as { config: cloudflare.CfdTunnelConfig };
    assert(
      Array.isArray(body.config.ingress),
      "config.ingress must be an array",
    );
    assert(
      body.config.ingress.at(-1)?.hostname === undefined,
      "final ingress rule must be a catch-all (no hostname)",
    );
  }

  console.log("[4] deleteCfdTunnel -> DELETE, 404 idempotent ...");
  {
    const { client, calls } = recorder(() => ({}));
    const res = await cloudflare.deleteCfdTunnel(client, ACCOUNT, TUNNEL_ID);
    assert(res === "deleted", "delete returns deleted");
    assert(calls[0].method === "DELETE", "delete is DELETE");
    assert(
      calls[0].path === `/accounts/${ACCOUNT}/cfd_tunnel/${TUNNEL_ID}`,
      `bad delete path: ${calls[0].path}`,
    );
  }

  console.log("[5] resolve: looks the name up first and adopts the match ...");
  {
    const { client, calls } = recorder((call) => [adoptable(call.path)]);
    const res = await resolveHostClusterTunnel(
      client,
      ACCOUNT,
      CLUSTER,
      noOwner,
    );
    assert(
      res.origin === TUNNEL_ORIGIN.adopted,
      `want adopted, got ${res.origin}`,
    );
    assert(res.tunnel.id === ADOPTED_ID, "must adopt the listed tunnel");
    assert(
      calls.every((c) => c.method !== "POST"),
      "an existing tunnel must not be re-created",
    );
    const q = new URLSearchParams(calls[0].path.split("?")[1] ?? "");
    assert(
      calls[0].path.startsWith(`/accounts/${ACCOUNT}/cfd_tunnel?`),
      `bad lookup path: ${calls[0].path}`,
    );
    assert(q.get("is_deleted") === "false", "deleted tunnels must be excluded");
    assert(
      q.get("per_page") !== null,
      "per_page must be pinned, not defaulted",
    );
    assert(
      (q.get("name") ?? "").includes(CLUSTER.id),
      `tunnel name must be globally unique (carry the cluster id), got ${q.get("name")}`,
    );
  }

  console.log("[6] resolve: creates when no tunnel carries the name ...");
  {
    const { client, calls } = recorder((call) => {
      if (call.method === "POST") return createdTunnel();
      return [];
    });
    const res = await resolveHostClusterTunnel(
      client,
      ACCOUNT,
      CLUSTER,
      noOwner,
    );
    assert(
      res.origin === TUNNEL_ORIGIN.created,
      `want created, got ${res.origin}`,
    );
    assert(res.tunnel.id === CREATED_ID, "must return the created tunnel");
    const body = calls[1]?.body as { name: string; config_src: string };
    assert(
      body.name.includes(CLUSTER.id),
      `created tunnel name must be globally unique, got ${body.name}`,
    );
    assert(
      body.config_src === cloudflare.CFD_TUNNEL_CONFIG_SRC.cloudflare,
      "created tunnel must be remotely managed",
    );
  }

  console.log("[7] resolve: a near-miss name is never adopted ...");
  {
    const { client } = recorder((call) => {
      if (call.method === "POST") return createdTunnel();
      return [nearMiss(call.path)];
    });
    const res = await resolveHostClusterTunnel(
      client,
      ACCOUNT,
      CLUSTER,
      noOwner,
    );
    assert(
      res.tunnel.id === CREATED_ID && res.origin === TUNNEL_ORIGIN.created,
      `a name that only shares a prefix must not be adopted, got ${res.tunnel.id}`,
    );
  }

  console.log("[8] resolve: a create lost to a duplicate-name race adopts ...");
  // The first lookup has to miss for the create to run at all, so the race is a
  // client that only starts reporting the tunnel once the POST has been made.
  for (const conflict of duplicateNameErrors) {
    let raced = false;
    const { client } = recorder((call) => {
      if (call.method === "POST") {
        raced = true;
        throw conflict;
      }
      if (!raced) return [];
      return [adoptable(call.path)];
    });
    const res = await resolveHostClusterTunnel(
      client,
      ACCOUNT,
      CLUSTER,
      noOwner,
    );
    assert(
      res.origin === TUNNEL_ORIGIN.adopted && res.tunnel.id === ADOPTED_ID,
      `${conflict.name} must adopt the tunnel that won the race`,
    );
  }

  console.log("[9] resolve: a non-duplicate create failure propagates ...");
  for (const status of [403, 404, 500]) {
    const failure = new cloudflare.CloudflareHttpError(
      status,
      "POST",
      "/accounts/x/cfd_tunnel",
      '{"success":false,"errors":[{"code":1000,"message":"nope"}]}',
    );
    let attempted = false;
    const { client } = recorder((call) => {
      if (call.method === "POST") {
        attempted = true;
        throw failure;
      }
      if (!attempted) return [];
      return [adoptable(call.path)];
    });
    const err = await expectThrow(
      () => resolveHostClusterTunnel(client, ACCOUNT, CLUSTER, noOwner),
      `a ${status} create failure must not be treated as adoptable`,
    );
    assert(err === failure, `${status} must propagate unchanged`);
  }

  console.log("[10] resolve: a duplicate whose lookup misses rethrows ...");
  {
    const conflict = duplicateNameErrors[0];
    const { client } = recorder((call) => {
      if (call.method === "POST") throw conflict;
      return [];
    });
    const err = await expectThrow(
      () => resolveHostClusterTunnel(client, ACCOUNT, CLUSTER, noOwner),
      "a duplicate with no matching tunnel must not resolve",
    );
    assert(err === conflict, "the original create error must be rethrown");
  }

  console.log("[11] resolve: a locally-managed tunnel is refused ...");
  {
    const { client, calls } = recorder((call) => [
      {
        id: ADOPTED_ID,
        name: listedName(call.path),
        config_src: cloudflare.CFD_TUNNEL_CONFIG_SRC.local,
      },
    ]);
    const err = await expectThrow(
      () => resolveHostClusterTunnel(client, ACCOUNT, CLUSTER, noOwner),
      "a locally-managed tunnel cannot take a remote ingress config",
    );
    assert(
      err instanceof Error && err.message.includes(ADOPTED_ID),
      "the refusal must name the tunnel",
    );
    assert(
      calls.every((c) => c.method !== "POST"),
      "a refused adoption must not fall through to a create",
    );
  }

  console.log("[12] resolve: another cluster's tunnel is refused ...");
  {
    const { client } = recorder((call) => [adoptable(call.path)]);
    const err = await expectThrow(
      () =>
        resolveHostClusterTunnel(client, ACCOUNT, CLUSTER, ownedByOtherCluster),
      "a tunnel bound to another host cluster must not be adopted",
    );
    assert(
      err instanceof Error && err.message.includes(OTHER_CLUSTER_ID),
      "the refusal must name the owning cluster",
    );
  }

  console.log("[13] cloudflared manifests: namespace + token Secret ...");
  const objs = k8s.buildCloudflaredManifests({ tunnelToken: "TOKEN123" });
  const ns = objs.find((o) => o.kind === "Namespace") as V1Namespace;
  const secret = objs.find((o) => o.kind === "Secret") as V1Secret;
  const dep = objs.find((o) => o.kind === "Deployment") as V1Deployment;
  assert(ns?.metadata?.name === k8s.CLOUDFLARED_NAMESPACE, "namespace present");
  assert(
    secret?.stringData?.token === "TOKEN123",
    "Secret must carry the connector token",
  );

  console.log(
    "[14] cloudflared Deployment: pinned image + TUNNEL_TOKEN env ...",
  );
  const container = dep?.spec?.template?.spec?.containers?.[0];
  assert(
    container?.image === "cloudflare/cloudflared:2026.6.1",
    `image must be pinned, got ${container?.image}`,
  );
  const tokenEnv = container?.env?.find((e) => e.name === "TUNNEL_TOKEN");
  assert(
    tokenEnv?.valueFrom?.secretKeyRef?.key === "token",
    "TUNNEL_TOKEN must come from the token Secret via secretKeyRef",
  );
  assert(
    dep?.spec?.template?.spec?.containers?.[0]?.args?.includes("run") === true,
    "cloudflared must run the tunnel",
  );

  console.log("");
  console.log("OK - cluster-tunnel smoke (14/14 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
