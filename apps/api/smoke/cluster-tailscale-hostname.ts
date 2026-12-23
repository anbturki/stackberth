// Smoke for clusterTailscaleHostname: locks the format that install.sh's
// tailscale up + K3s --tls-san + agent K3S_URL all key off. Drift here
// breaks worker join (agent dials a stale device under MagicDNS).

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clusterTailscaleHostname,
  expectedTailnetFqdn,
} from "../src/services/cluster-bootstrap.service";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

async function main() {
  console.log("[1] deterministic suffix: same input -> same output ...");
  const cluster = { slug: "acme-cluster", id: "dpp698ltazzj44sdoh478pm9" };
  const a = clusterTailscaleHostname(cluster);
  const b = clusterTailscaleHostname(cluster);
  assert(a === b, `not deterministic: ${a} vs ${b}`);
  assert(a === "acme-cluster-dpp698lt", `unexpected hostname: ${a}`);

  console.log("[2] suffix is exactly the first 8 chars of cluster.id ...");
  assert(a.endsWith("-dpp698lt"), `suffix not first 8 of id: ${a}`);

  console.log("[3] different cluster.id -> different hostname ...");
  const other = clusterTailscaleHostname({
    slug: "acme-cluster",
    id: "xyz123abcfresh-id-here",
  });
  assert(other !== a, "different id should yield different hostname");
  assert(other === "acme-cluster-xyz123ab", `unexpected hostname: ${other}`);

  console.log("[4] long slug is truncated to keep total <= 63 chars ...");
  const longSlug = "x".repeat(80);
  const longResult = clusterTailscaleHostname({
    slug: longSlug,
    id: "abcdefgh-rest",
  });
  assert(longResult.length <= 63, `result over 63 chars: ${longResult.length}`);
  assert(longResult.endsWith("-abcdefgh"), `id suffix missing: ${longResult}`);

  console.log(
    "[5] truncation does not leave a trailing '-' before the suffix ...",
  );
  // 54-char slug ending in - would otherwise produce "xxx---abcdefgh".
  const trailingDash = clusterTailscaleHostname({
    slug: `${"x".repeat(53)}-`,
    id: "abcdefgh-rest",
  });
  assert(
    !trailingDash.includes("---"),
    `trailing dash collapse failed: ${trailingDash}`,
  );

  console.log("[6] expectedTailnetFqdn composes hostname + suffix ...");
  // Requires TAILSCALE_MAGIC_DNS_SUFFIX in env.
  if (!process.env.TAILSCALE_MAGIC_DNS_SUFFIX) {
    console.log("    skipping [6]: TAILSCALE_MAGIC_DNS_SUFFIX unset");
  } else {
    const fqdn = expectedTailnetFqdn(cluster);
    const suffix = process.env.TAILSCALE_MAGIC_DNS_SUFFIX;
    assert(
      fqdn === `acme-cluster-dpp698lt.${suffix}`,
      `unexpected fqdn: ${fqdn}`,
    );
  }

  console.log("[7] empty slug still produces a usable hostname ...");
  // Belt-and-suspenders: if deriveHostClusterSlug ever returns empty (it
  // shouldn't - it has a `host` fallback), the id partial still anchors
  // the hostname so install.sh has something to use.
  const emptySlug = clusterTailscaleHostname({ slug: "", id: "abcdefghij" });
  assert(emptySlug === "-abcdefgh", `empty slug fallback: ${emptySlug}`);

  console.log("[8] short cluster.id still slices safely ...");
  const shortId = clusterTailscaleHostname({ slug: "x", id: "abc" });
  assert(shortId === "x-abc", `short id fallback: ${shortId}`);

  // Fail-closed guard: with the tailnet suffix unconfigured, expectedTailnetFqdn
  // throws a coded error that does NOT leak the env-var name. config snapshots
  // process.env at import, so deleting the var in THIS process can't reach the
  // already-parsed config - run the check in a subprocess started with the var
  // unset, so config genuinely parses it as absent (correct in any env, unlike
  // a runtime delete that silently no-ops when the var was set at boot).
  console.log(
    "[9] expectedTailnetFqdn fails closed when the tailnet suffix is unset ...",
  );
  const servicePath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../src/services/cluster-bootstrap.service.ts",
  );
  const probe = [
    `const m = await import(${JSON.stringify(servicePath)});`,
    `try { m.expectedTailnetFqdn({ slug: "x", id: "abc12345" }); process.exit(2); }`,
    `catch (e) {`,
    `  const code = e?.code ?? "";`,
    `  const leaks = String(e?.message ?? "").includes("TAILSCALE_MAGIC_DNS_SUFFIX");`,
    `  process.exit(code === "device_auth.handback_tailnet_suffix_unconfigured" && !leaks ? 0 : 3);`,
    `}`,
  ].join("\n");
  const probeEnv = { ...process.env };
  delete probeEnv.TAILSCALE_MAGIC_DNS_SUFFIX;
  // --env-file=/dev/null: Bun auto-loads a sibling .env, which would silently
  // re-add the var we just deleted and defeat the fail-closed check when this
  // smoke runs locally (a .env exists) vs the container (none).
  const probeRun = spawnSync("bun", ["--env-file=/dev/null", "-e", probe], {
    env: probeEnv,
    encoding: "utf8",
  });
  assert(
    probeRun.status === 0,
    `expected a clean fail-closed throw (coded, no env-var leak); ` +
      `subprocess exit=${probeRun.status}\n${probeRun.stderr ?? ""}`,
  );

  console.log("");
  console.log("OK - cluster-tailscale-hostname smoke (9/9 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
