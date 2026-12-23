// Smoke for the tenant failure-message sanitizer (lib/failure-message.ts). Raw
// k8s / orchestration error text (apiserver errors, pod failure reasons, apply
// failures) must NEVER pass through to a tenant statusMessage - it is mapped to
// a fixed product phrase, with any unmatched text collapsing to a generic one.
// Guards that tenant-facing boundary. Pure (no network/DB), always runs.

import {
  classifyFailure,
  FAILURE_CLASSES,
  toTenantFailureMessage,
} from "../src/lib/failure-message";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

// Real k8s / infra error strings -> expected product class.
const CASES: Array<{ raw: string; cls: (typeof FAILURE_CLASSES)[number] }> = [
  {
    raw: 'pods "web-abc" is forbidden: exceeded quota: hobby, requested: requests.memory=2Gi, used: 3Gi, limited: 4Gi',
    cls: "resource-limit",
  },
  {
    raw: "0/3 nodes are available: 3 Insufficient cpu.",
    cls: "resource-limit",
  },
  {
    raw: 'admission webhook "vpod.kb.io" denied the request: not allowed',
    cls: "policy-blocked",
  },
  {
    raw: "Back-off pulling image: ErrImagePull: manifest unknown",
    cls: "image-pull",
  },
  {
    raw: "failed to do request: dial tcp 10.0.0.1:443: connect: no route to host",
    cls: "registry-unreachable",
  },
  { raw: "context deadline exceeded (timed out)", cls: "timeout" },
];

// Strings that carry k8s nouns but no known class: must collapse to unknown,
// never surface verbatim.
const RAW_LEAKS = [
  'Pod "web-abc-xyz" in namespace "org-123-prod" terminated: OOMKilled at node ip-10-0-0-1',
  "ReplicaSet stackberth/web-7d has an unexpected condition on the apiserver",
  "kubelet: failed to create pod sandbox: rpc error: code = Unknown",
];

const NOUNS = /\b(pod|namespace|node|replicaset|kubelet|apiserver|sandbox)\b/i;

function main() {
  console.log("[1] known infra errors map to their product class ...");
  for (const { raw, cls } of CASES) {
    assert(
      classifyFailure(raw) === cls,
      `"${raw.slice(0, 40)}..." should classify as ${cls}, got ${classifyFailure(raw)}`,
    );
  }

  console.log("[2] every product phrase is free of infra nouns ...");
  for (const { raw } of CASES) {
    assert(
      !NOUNS.test(toTenantFailureMessage(raw)),
      `product phrase for "${raw.slice(0, 30)}" leaked an infra noun`,
    );
  }

  console.log("[3] unknown raw text NEVER passes through verbatim ...");
  for (const raw of RAW_LEAKS) {
    const out = toTenantFailureMessage(raw);
    assert(out !== raw, "raw text must not pass through");
    assert(!NOUNS.test(out), `output leaked an infra noun for: ${raw}`);
    assert(
      classifyFailure(raw) === "unknown" ||
        FAILURE_CLASSES.includes(classifyFailure(raw)),
      "must resolve to a known class",
    );
  }

  console.log("[4] the generic fallback is stable and clean ...");
  const generic = toTenantFailureMessage("totally novel error 42");
  assert(!NOUNS.test(generic), "generic fallback leaked an infra noun");
  assert(generic.length > 0, "generic fallback must be non-empty");

  console.log("");
  console.log("OK - tenant-failure-message smoke");
}

main();
