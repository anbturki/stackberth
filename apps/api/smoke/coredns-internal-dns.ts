// Smoke for the flat internal-DNS CoreDNS block (coredns-internal-dns.ts).
// Pins the generator + Corefile surgery: A+AAAA template with query-time
// client-namespace metadata, idempotent insert into the catch-all server block,
// clean disable, correct anchoring with sibling blocks present, tolerance of a
// plugin on the brace line, and a loud failure when there is no `.` block.
// Pure (no network/DB), so it always runs (no env gate).

import { STACKBERTH_INTERNAL_SUFFIX } from "@aliturki/stackberth-common/constants";
import {
  buildInternalDnsTemplate,
  STACKBERTH_DNS_BEGIN_MARKER,
  withStackberthInternalDns,
} from "@aliturki/stackberth-core/manifest";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

const K3S_COREFILE = `.:53 {
    errors
    health
    kubernetes cluster.local in-addr.arpa ip6.arpa {
      pods verified
      fallthrough in-addr.arpa ip6.arpa
    }
    forward . /etc/resolv.conf
    cache 30
}
`;

async function main() {
  console.log("[1] template carries A + AAAA + query-time namespace ...");
  const tmpl = buildInternalDnsTemplate();
  assert(
    tmpl.includes(`template IN A ${STACKBERTH_INTERNAL_SUFFIX}`),
    "missing A template block",
  );
  assert(
    tmpl.includes(`template IN AAAA ${STACKBERTH_INTERNAL_SUFFIX}`),
    "missing AAAA template block",
  );
  assert(
    tmpl.includes("{{ .Meta `kubernetes/client-namespace` }}"),
    "answer must read the caller namespace from metadata",
  );
  assert(
    tmpl.includes(".svc.cluster.local"),
    "answer must CNAME to the cluster-local service",
  );

  console.log("[2] inserts into the catch-all .:53 block ...");
  const once = withStackberthInternalDns(K3S_COREFILE, true);
  assert(once.includes(STACKBERTH_DNS_BEGIN_MARKER), "block not inserted");
  assert(
    once.indexOf(STACKBERTH_DNS_BEGIN_MARKER) > once.indexOf(".:53 {"),
    "block must land inside the .:53 server block",
  );

  console.log("[3] idempotent: apply twice === apply once ...");
  const twice = withStackberthInternalDns(once, true);
  assert(twice === once, "re-applying must be a no-op");

  console.log("[4] disable restores the original Corefile ...");
  const off = withStackberthInternalDns(once, false);
  assert(off === K3S_COREFILE, "disable must remove the managed block exactly");

  console.log("[5] anchors on .:53 even with an earlier sibling block ...");
  const withSibling = `health:8080 {\n    bind 0.0.0.0\n}\n\n${K3S_COREFILE}`;
  const sibling = withStackberthInternalDns(withSibling, true);
  assert(
    sibling.indexOf(STACKBERTH_DNS_BEGIN_MARKER) > sibling.indexOf(".:53 {"),
    "block must go into .:53, not the first brace block",
  );
  assert(
    sibling.indexOf(STACKBERTH_DNS_BEGIN_MARKER) >
      sibling.indexOf("health:8080 {"),
    "the sibling health block must be left untouched before .:53",
  );

  console.log("[6] tolerates a plugin on the opening-brace line ...");
  const inline = withStackberthInternalDns(
    ".:53 { errors\n  cache 30\n}\n",
    true,
  );
  assert(
    inline.includes(STACKBERTH_DNS_BEGIN_MARKER),
    "must insert even when a plugin shares the brace line (no silent no-op)",
  );

  console.log("[7] no catch-all block -> fails loud ...");
  let threw = false;
  try {
    withStackberthInternalDns("health:8080 {\n  bind 0.0.0.0\n}\n", true);
  } catch {
    threw = true;
  }
  assert(threw, "must throw when there is no `.` server block to inject into");

  console.log("");
  console.log("OK - coredns-internal-dns smoke (7/7 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
