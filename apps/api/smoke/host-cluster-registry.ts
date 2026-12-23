// Internal smoke for the host-cluster k8s client registry.
// Imports the api-layer singleton directly; no HTTP.
//
// Required env:
//   HOST_CLUSTER_ID              an existing host_cluster.id with
//                                kubeconfigEncryptedB64 populated
//   DATABASE_URL
//   STACKBERTH_CREDENTIALS_ENC_KEY
//
// Run:
//   HOST_CLUSTER_ID=<id> bun run apps/api/smoke/host-cluster-registry.ts

import { NotFoundError } from "../src/lib/errors";
import { getHostClusterRegistry } from "../src/lib/host-cluster-registry";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}`);
    process.exit(78);
  }
  return value;
}

const HOST_CLUSTER_ID = requireEnv("HOST_CLUSTER_ID");

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

async function main() {
  const registry = getHostClusterRegistry();

  console.log("[1/4] cache hit returns same client reference ...");
  const first = await registry.get(HOST_CLUSTER_ID);
  const second = await registry.get(HOST_CLUSTER_ID);
  assert(first === second, "second get() did not return the cached client");

  console.log("[2/4] invalidate() forces rebuild ...");
  registry.invalidate(HOST_CLUSTER_ID);
  const third = await registry.get(HOST_CLUSTER_ID);
  assert(
    third !== first,
    "post-invalidate get() returned the old client (cache not cleared)",
  );

  console.log("[3/4] unknown id throws NotFoundError ...");
  try {
    await registry.get("nonexistent-host-cluster-id");
    throw new Error("expected NotFoundError, got success");
  } catch (err) {
    assert(
      err instanceof NotFoundError,
      `expected NotFoundError, got ${err instanceof Error ? `${err.constructor.name}: ${err.message}` : String(err)}`,
    );
  }

  console.log("[4/4] live: client.core.listNamespace() returns items ...");
  const ns = await third.core.listNamespace();
  assert(
    Array.isArray(ns.items) && ns.items.length > 0,
    `expected non-empty items[], got ${JSON.stringify(ns.items?.length)}`,
  );
  console.log(`      namespaces=${ns.items.length}`);

  console.log("SMOKE OK");
}

main().catch((err) => {
  console.error("SMOKE FAIL:", err instanceof Error ? err.message : err);
  process.exit(1);
});
