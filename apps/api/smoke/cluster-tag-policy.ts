// Smoke for the per-cluster tailnet ACL policy transform.
// A cluster's tag needs BOTH a tagOwner and an intra-tag self-grant; the
// grant cannot be left to hand-management: its absence silently blocks a worker
// join (deny-by-default, "no matching peer"). These pure transforms drive the
// console's auto-management. Pure (no live Tailscale write - that would mutate
// the shared multi-tenant policy), so it always runs (no env gate).

import Hjson from "hjson";
import {
  applyClusterTagPolicy,
  stripClusterTagPolicy,
} from "../src/lib/tailscale-acl-ops";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

type Grant = { src?: string[]; dst?: string[]; ip?: string[] };
type Acl = { tagOwners?: Record<string, string[]>; grants?: Grant[] };

const TAG = "tag:tenant-platform-stackberth-cluster";
const OTHER = "tag:tenant-platform-main";
const OWNERS = ["autogroup:admin", "tag:k3s-node"];

// Mirrors the live policy shape: an unrelated tenant self-grant + the console
// impersonation grant must survive every transform untouched.
const BASE: Acl = {
  tagOwners: {
    "tag:k3s-node": ["autogroup:admin"],
    [OTHER]: ["autogroup:admin", "tag:k3s-node"],
  },
  grants: [
    { src: ["autogroup:admin"], dst: ["*"], ip: ["*"] },
    { src: [OTHER], dst: [OTHER], ip: ["*"] },
    { src: ["tag:stackberth-console"], dst: ["tag:k8s-operator"], ip: ["443"] },
  ],
};

function selfGrants(acl: Acl, tag: string): Grant[] {
  return (acl.grants ?? []).filter(
    (g) => g.src?.length === 1 && g.src[0] === tag && g.dst?.[0] === tag,
  );
}

async function main() {
  const baseText = Hjson.stringify(BASE);

  console.log("[1] apply adds tagOwner + self-grant when absent ...");
  const added = applyClusterTagPolicy(baseText, TAG, OWNERS);
  assert(added !== null, "apply should return changed text");
  const a = Hjson.parse(added) as Acl;
  assert(
    JSON.stringify(a.tagOwners?.[TAG]) === JSON.stringify(OWNERS),
    `tagOwner not set correctly: ${JSON.stringify(a.tagOwners?.[TAG])}`,
  );
  const sg = selfGrants(a, TAG);
  assert(sg.length === 1, `want exactly 1 self-grant, got ${sg.length}`);
  assert(
    JSON.stringify(sg[0].ip) === JSON.stringify(["*"]),
    `self-grant ip should be ["*"], got ${JSON.stringify(sg[0].ip)}`,
  );

  console.log("[2] unrelated grants + tagOwners are preserved ...");
  assert(selfGrants(a, OTHER).length === 1, "other cluster self-grant dropped");
  assert(
    (a.grants ?? []).some((g) => g.dst?.[0] === "tag:k8s-operator"),
    "console impersonation grant dropped",
  );
  assert(a.tagOwners?.["tag:k3s-node"] !== undefined, "k3s-node owner dropped");
  assert(
    (a.grants ?? []).length === (BASE.grants ?? []).length + 1,
    "exactly one grant should be added",
  );

  console.log("[3] apply is idempotent (no-op once present) ...");
  assert(
    applyClusterTagPolicy(added, TAG, OWNERS) === null,
    "second apply must return null (no write)",
  );

  console.log("[4] apply only adds new owners, never a duplicate grant ...");
  const reOwned = applyClusterTagPolicy(added, TAG, ["autogroup:admin"]);
  assert(reOwned === null, "re-adding an existing owner must be a no-op");

  console.log("[5] strip removes only the target tagOwner + self-grant ...");
  const stripped = stripClusterTagPolicy(added, TAG);
  assert(stripped !== null, "strip should return changed text");
  const s = stripParse(stripped);
  assert(s.tagOwners?.[TAG] === undefined, "target tagOwner not removed");
  assert(selfGrants(s, TAG).length === 0, "target self-grant not removed");
  assert(selfGrants(s, OTHER).length === 1, "other cluster self-grant removed");
  assert(
    (s.grants ?? []).some((g) => g.dst?.[0] === "tag:k8s-operator"),
    "console impersonation grant removed by strip",
  );

  console.log("[6] strip is idempotent (no-op once absent) ...");
  assert(
    stripClusterTagPolicy(stripped, TAG) === null,
    "second strip must return null (no write)",
  );

  console.log("[7] apply -> strip round-trips back to the original policy ...");
  const roundTrip = stripParse(stripped);
  assert(
    JSON.stringify(roundTrip.grants) === JSON.stringify(BASE.grants),
    "grants not restored to original after apply+strip",
  );
  assert(
    JSON.stringify(roundTrip.tagOwners) === JSON.stringify(BASE.tagOwners),
    "tagOwners not restored to original after apply+strip",
  );

  console.log("");
  console.log("OK - cluster-tag-policy smoke (7/7 checks)");
}

function stripParse(text: string): Acl {
  return Hjson.parse(text) as Acl;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
