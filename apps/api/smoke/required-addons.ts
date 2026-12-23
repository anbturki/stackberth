// Smoke for the required host-cluster addon set (auto-install + lock feature).
// Pure (no DB/network). Pins that a zot-addon cluster requires the registry while
// a byo cluster does not, and that the always-on core (cert-manager,
// metrics-server, cloudnative-pg) is required regardless - the single definition
// the auto-installer, the doctor, and the install/uninstall guards all read.

import {
  CORE_HOST_CLUSTER_ADDONS,
  requiredHostClusterAddons,
  VISIBLE_HOST_CLUSTER_ADDONS,
} from "@aliturki/stackberth-common/constants";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

async function main() {
  console.log("[1] core is always required ...");
  for (const kind of ["cert-manager", "metrics-server", "cloudnative-pg"]) {
    assert(
      CORE_HOST_CLUSTER_ADDONS.includes(kind as never),
      `core includes ${kind}`,
    );
  }

  console.log("[2] zot-addon cluster requires the registry ...");
  const zotAddon = requiredHostClusterAddons("zot-addon");
  assert(zotAddon.includes("zot"), "zot-addon requires zot");
  assert(zotAddon.includes("cert-manager"), "zot-addon requires cert-manager");

  console.log("[3] byo cluster does NOT require zot ...");
  const byo = requiredHostClusterAddons("byo");
  assert(!byo.includes("zot"), "byo excludes zot");
  assert(byo.includes("cloudnative-pg"), "byo still requires cnpg");

  console.log("[4] required addons are NOT in the manual install catalog ...");
  for (const kind of requiredHostClusterAddons("zot-addon")) {
    assert(
      !VISIBLE_HOST_CLUSTER_ADDONS.includes(kind),
      `${kind} is not a manual tile`,
    );
  }

  console.log("");
  console.log("OK - required-addons smoke (4/4 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
