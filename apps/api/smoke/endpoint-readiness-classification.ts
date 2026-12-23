// Locks the isEndpointServing classification: real HTTP responses are
// reachable; CF 52x + gateway 502/503/504 are not. Pure (no DB/network).

import { isEndpointServing } from "../src/services/endpoint-readiness.policy";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function main() {
  console.log("[1] real app responses count as reachable ...");
  for (const s of [200, 204, 301, 302, 307, 401, 403, 404, 418, 500]) {
    assert(isEndpointServing(s), `status ${s} should be reachable (got not)`);
  }

  console.log("[2] edge/gateway-not-ready statuses keep waiting ...");
  for (const s of [
    502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530,
  ]) {
    assert(
      !isEndpointServing(s),
      `status ${s} should NOT be treated as reachable`,
    );
  }

  console.log(
    "[3] a zero/absent status (connection/TLS error) keeps waiting ...",
  );
  assert(!isEndpointServing(0), "status 0 must not be reachable");

  console.log("");
  console.log("OK - endpoint-readiness-classification smoke");
}

main();
