// Smoke for cert-manager ClusterIssuer rendering + the CF-token secret +
// the safe Ingress issuer default. Covers the token-absent and
// token-present scenarios, the bad-email guard, and pins that the Ingress
// default is the always-installed httpProd issuer (never a missing DNS-01 one).
// Pure (no network/DB), so it always runs (no env gate).

import { CLUSTER_ISSUERS } from "@aliturki/stackberth-common/constants";
import { synthesizeIngress } from "@aliturki/stackberth-core/manifest";
import { certManagerInstaller } from "../src/services/addons/cert-manager";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function countIssuers(yaml: string, name: string): number {
  return yaml.split("\n").filter((l) => l.trim() === `name: ${name}`).length;
}

const EMAIL = "ops@example.com";

async function main() {
  const render = certManagerInstaller.extraManifestsTemplate;
  const secrets = certManagerInstaller.preInstallSecretsTemplate;
  assert(render && secrets, "cert-manager installer missing required hooks");

  console.log("[1] token absent -> HTTP-01 issuers only ...");
  const http = render({ acmeEmail: EMAIL, dns01: false }).yaml;
  assert(
    countIssuers(http, CLUSTER_ISSUERS.httpStaging) === 1,
    "want http staging",
  );
  assert(countIssuers(http, CLUSTER_ISSUERS.httpProd) === 1, "want http prod");
  assert(
    countIssuers(http, CLUSTER_ISSUERS.dnsProd) === 0,
    "must NOT render the DNS-01 issuer without a token",
  );

  console.log(
    "[2] token present -> adds DNS-01 issuers w/ apiTokenSecretRef ...",
  );
  const dns = render({ acmeEmail: EMAIL, dns01: true }).yaml;
  assert(
    countIssuers(dns, CLUSTER_ISSUERS.dnsStaging) === 1,
    "want dns staging",
  );
  assert(countIssuers(dns, CLUSTER_ISSUERS.dnsProd) === 1, "want dns prod");
  assert(
    dns.includes("apiTokenSecretRef"),
    "DNS-01 solver must use apiTokenSecretRef",
  );
  assert(
    !dns.includes("apiKeySecretRef"),
    "must use the API-token shape, not the legacy API-key shape",
  );

  console.log("[3] bad email -> rejected ...");
  let threw = false;
  try {
    render({ acmeEmail: "not-an-email", dns01: false });
  } catch {
    threw = true;
  }
  assert(threw, "must reject a malformed ACME email");

  console.log("[4] CF-token secret: absent vs present vs whitespace ...");
  assert(secrets({}).length === 0, "no token -> no secret");
  assert(
    secrets({ cloudflareApiToken: "  " }).length === 0,
    "whitespace -> no secret",
  );
  const made = secrets({ cloudflareApiToken: "cf-token-xyz" });
  assert(made.length === 1, "token -> one secret");
  assert(made[0]?.namespace === "cert-manager", "secret in cert-manager ns");
  assert(
    Object.values(made[0]?.stringData ?? {}).includes("cf-token-xyz"),
    "secret must carry the token value",
  );

  console.log(
    "[5] Ingress default issuer is the always-installed httpProd ...",
  );
  const ing = synthesizeIngress({
    serviceId: "svc",
    serviceSlug: "smoke",
    organizationId: "org",
    organizationSlug: "smoke-org",
    namespace: "default",
    imageRef: "registry.example/smoke:latest",
    port: 3000,
    ingress: {
      enabled: true,
      host: "smoke.example.test",
      ingressClassName: "traefik",
    },
  });
  assert(
    ing?.metadata?.annotations?.["cert-manager.io/cluster-issuer"] ===
      CLUSTER_ISSUERS.httpProd,
    "an issuer-less Ingress must fall back to httpProd, never a maybe-missing DNS-01 issuer",
  );

  console.log("");
  console.log("OK - cert-manager-issuers smoke (5/5 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
