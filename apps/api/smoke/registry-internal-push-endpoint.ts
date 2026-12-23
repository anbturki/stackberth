// Smoke for the build-push endpoint contract. Builds push image + cache to the
// in-cluster zot Service (ZOT_INTERNAL_ENDPOINT) instead of the public host to
// dodge the Cloudflare edge's 100MB request-body cap (a large cache-blob PUT
// returned 413 through the public host). That bypass only works if the push
// ref also trips isInternalRegistryRef, which flips BuildKit to plain-HTTP -
// zot's ClusterIP terminates no TLS. If the two ever drift, builds would push
// HTTPS to a plain-HTTP endpoint and fail silently. This locks the coupling.
// Pure (no DB/network).

import { k8s } from "@aliturki/stackberth-core/clients";
import { ZOT_INTERNAL_ENDPOINT } from "../src/services/addons/zot-service";

const { isInternalRegistryRef } = k8s;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function main() {
  const pushRef = `${ZOT_INTERNAL_ENDPOINT}/org123/svc456:v1`;
  const cacheRef = `${ZOT_INTERNAL_ENDPOINT}/org123/svc456/cache`;

  console.log("[1] internal push ref trips the plain-HTTP path ...");
  assert(
    isInternalRegistryRef(pushRef),
    `push ref must match isInternalRegistryRef: ${pushRef}`,
  );
  assert(
    isInternalRegistryRef(cacheRef),
    `cache ref must match isInternalRegistryRef: ${cacheRef}`,
  );

  console.log("[2] a public host ref does NOT (would push HTTPS via CF) ...");
  assert(
    !isInternalRegistryRef("registry-acme-cloud.example.com/org123/svc456:v1"),
    "public host must not be treated as internal/insecure",
  );

  console.log("");
  console.log("OK - registry-internal-push-endpoint smoke");
}

main();
