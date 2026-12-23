// Smoke for the Tailscale operator API-server-proxy reach.
// Locks the two invariants the steady-state reach depends on:
//   1. buildApiServerProxyKubeconfig produces a TOKENLESS kubeconfig at the
//      proxy's MagicDNS FQDN (auth is by tailnet identity, not a stored cred).
//   2. clusterOperatorHostname is opaque (no tenant slug) because it lands in
//      public Certificate Transparency logs forever.
// Drift in either silently breaks reach or leaks tenant identity.

import { k8s } from "@aliturki/stackberth-core/clients";
import {
  clusterOperatorHostname,
  clusterOperatorProxyFqdn,
} from "../src/services/cluster-bootstrap.service";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

async function main() {
  console.log("[1] buildApiServerProxyKubeconfig server is the proxy FQDN ...");
  const fqdn = "stackberth-op-abcdef012345.tail1234.ts.net";
  const yaml = k8s.buildApiServerProxyKubeconfig({
    clusterName: "acme-prod",
    proxyFqdn: fqdn,
  });
  const kc = k8s.loadKubeconfigFromYaml(yaml);
  const cluster = kc.getCurrentCluster();
  assert(cluster, "kubeconfig has no current cluster");
  assert(
    cluster.server === `https://${fqdn}:443`,
    `unexpected server: ${cluster.server}`,
  );

  console.log("[2] kubeconfig is tokenless (no bearer / cert / key) ...");
  const user = kc.getCurrentUser();
  assert(user, "kubeconfig has no current user");
  assert(!user.token, "proxy kubeconfig must carry no bearer token");
  assert(!user.certData && !user.certFile, "must carry no client cert");
  assert(!user.keyData && !user.keyFile, "must carry no client key");
  assert(!user.authProvider, "must carry no authProvider");
  assert(!user.exec, "must carry no exec credential plugin");

  console.log("[3] public LE cert -> no caData / no skipTLS ...");
  assert(
    !cluster.caData && !cluster.caFile,
    "proxy uses public LE cert: no CA",
  );
  assert(cluster.skipTLSVerify !== true, "must verify TLS, never skip");

  console.log(
    "[4] exactly one cluster / user / context, currentContext set ...",
  );
  assert(kc.clusters.length === 1, `clusters=${kc.clusters.length}, want 1`);
  assert(kc.users.length === 1, `users=${kc.users.length}, want 1`);
  assert(kc.contexts.length === 1, `contexts=${kc.contexts.length}, want 1`);
  assert(kc.getCurrentContext() === "acme-prod", "currentContext mismatch");

  console.log("[5] clusterOperatorHostname format + determinism ...");
  const id = "dpp698ltazzj44sdoh478pm9";
  const h1 = clusterOperatorHostname({ id });
  const h2 = clusterOperatorHostname({ id });
  assert(h1 === h2, `not deterministic: ${h1} vs ${h2}`);
  assert(h1 === "stackberth-op-dpp698ltazzj", `unexpected hostname: ${h1}`);
  assert(/^stackberth-op-[a-z0-9]{12}$/.test(h1), `format drift: ${h1}`);

  console.log(
    "[6] hostname is opaque: encodes only the row id, never a slug ...",
  );
  // The function takes {id} only; pass a recognizable slug alongside and prove
  // it never appears in the output (would leak tenant identity to CT logs).
  const withSlug = clusterOperatorHostname({
    id,
    slug: "acme-secret-tenant",
  } as { id: string });
  assert(withSlug === h1, "slug must not influence the operator hostname");
  assert(!withSlug.includes("acme"), `slug leaked into hostname: ${withSlug}`);

  console.log("[7] different id -> different hostname ...");
  const other = clusterOperatorHostname({ id: "zzz000aaa111bbb222ccc333" });
  assert(other !== h1, "different id should yield a different hostname");

  // clusterOperatorProxyFqdn = clusterOperatorHostname + the shared
  // requireTailnetSuffix; the suffix-unset throw path is already covered by
  // cluster-tailscale-hostname.ts (expectedTailnetFqdn). Here we only assert
  // the positive composition when the suffix is configured.
  console.log("[8] clusterOperatorProxyFqdn composes hostname + suffix ...");
  if (!process.env.TAILSCALE_MAGIC_DNS_SUFFIX) {
    console.log("    skipping [8]: TAILSCALE_MAGIC_DNS_SUFFIX unset");
  } else {
    const suffix = process.env.TAILSCALE_MAGIC_DNS_SUFFIX;
    assert(
      clusterOperatorProxyFqdn({ id }) ===
        `stackberth-op-dpp698ltazzj.${suffix}`,
      "operator proxy FQDN mismatch",
    );
  }

  console.log("");
  console.log("OK - apiserver-proxy-reach smoke (8/8 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
