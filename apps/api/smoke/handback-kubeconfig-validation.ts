// Smoke for assertValidHandbackKubeconfig: exercises every reject path that
// blocks an attacker from POSTing a kubeconfig that points at someone else's
// box, uses non-https, omits current-context, or sneaks multiple clusters
// in. Imports the helper directly; no live API or cluster needed.

import { assertValidHandbackKubeconfig } from "../src/services/cluster-bootstrap.service";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

// Matches the new slug+id8 hostname format from clusterTailscaleHostname.
const EXPECTED_FQDN = "acme-cluster-abc12345.tail1234.ts.net";

const SAMPLE = `apiVersion: v1
kind: Config
clusters:
- name: stackberth
  cluster:
    server: https://${EXPECTED_FQDN}:6443
    certificate-authority-data: SGVsbG8sIFdvcmxkIQ==
users:
- name: stackberth-console
  user:
    token: sample-token
contexts:
- name: stackberth
  context:
    cluster: stackberth
    user: stackberth-console
current-context: stackberth
`;

function expectReject(yaml: string, errorCodeMatch: string, label: string) {
  try {
    assertValidHandbackKubeconfig({ yaml, expectedFqdn: EXPECTED_FQDN });
  } catch (err) {
    const code = (err as { code?: string }).code ?? "";
    assert(
      code.includes(errorCodeMatch),
      `${label}: expected error code to include ${JSON.stringify(errorCodeMatch)}; got ${code} - ${(err as Error).message}`,
    );
    return;
  }
  throw new Error(`${label}: expected reject; got accept`);
}

async function main() {
  console.log("[1] happy path: install.sh-shaped yaml passes ...");
  assertValidHandbackKubeconfig({
    yaml: SAMPLE,
    expectedFqdn: EXPECTED_FQDN,
  });

  console.log("[2] reject: oversize yaml ...");
  const filler = "# pad line\n".repeat(30_000);
  expectReject(SAMPLE + filler, "handback_kubeconfig_too_large", "oversize");

  console.log("[3] reject: unparseable yaml ...");
  expectReject(
    "not: a:\n  - valid: [",
    "handback_kubeconfig_invalid",
    "garbage yaml",
  );

  console.log("[4] reject: two clusters ...");
  const twoClusters = SAMPLE.replace(
    "clusters:\n- name: stackberth",
    `clusters:
- name: other
  cluster:
    server: https://other.example.com:6443
    certificate-authority-data: AAAA
- name: stackberth`,
  );
  expectReject(twoClusters, "handback_kubeconfig_invalid", "two clusters");

  console.log("[5] reject: two users ...");
  const twoUsers = SAMPLE.replace(
    "users:\n- name: stackberth-console",
    `users:
- name: other
  user:
    token: other
- name: stackberth-console`,
  );
  expectReject(twoUsers, "handback_kubeconfig_invalid", "two users");

  console.log("[6] reject: missing current-context ...");
  const noContext = SAMPLE.replace(/\ncurrent-context: stackberth\n/, "\n");
  expectReject(
    noContext,
    "handback_kubeconfig_invalid",
    "missing current-context",
  );

  console.log("[7] reject: http scheme ...");
  const http = SAMPLE.replace("https://", "http://");
  expectReject(http, "handback_kubeconfig_invalid", "http scheme");

  console.log("[8] reject: hostname mismatch (cross-tenant attempt) ...");
  const wrongHost = SAMPLE.replace(
    EXPECTED_FQDN,
    "attacker-cluster.tail1234.ts.net",
  );
  expectReject(
    wrongHost,
    "handback_kubeconfig_hostname_mismatch",
    "hostname mismatch",
  );

  console.log("[9] reject: subdomain-prefix bypass attempt ...");
  // Attacker tries `acme-cluster.tail1234.ts.net.attacker.com` - URL
  // hostname normalisation drops the trailing dot but keeps the suffix,
  // so URL.hostname is "acme-cluster.tail1234.ts.net.attacker.com"
  // and exact match rejects.
  const prefixBypass = SAMPLE.replace(
    EXPECTED_FQDN,
    `${EXPECTED_FQDN}.attacker.example`,
  );
  expectReject(
    prefixBypass,
    "handback_kubeconfig_hostname_mismatch",
    "subdomain bypass",
  );

  console.log("");
  console.log("OK - handback kubeconfig validation smoke (9/9 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
