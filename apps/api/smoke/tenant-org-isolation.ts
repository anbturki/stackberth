// Smoke for host-scoped org selection (selectHostOrg). Proves the structural
// tenant-isolation guarantee: the org a user acts under is always one that
// belongs to the HOST tenant, and an org from another tenant is never returned.
// This is the primitive the auth macro relies on. Pure (no DB/network).

import {
  type MembershipRow,
  selectHostOrg,
} from "@aliturki/stackberth-auth/org-resolution";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

// A user who belongs to an org in tenant A and an org in tenant B.
const MEMBERSHIPS: MembershipRow[] = [
  { organizationId: "org-a", orgTenantId: "tenant-a" },
  { organizationId: "org-b", orgTenantId: "tenant-b" },
];

function main() {
  console.log("[1] host tenant A -> the tenant-A org, never tenant-B's ...");
  const a = selectHostOrg(MEMBERSHIPS, "tenant-a");
  assert(a === "org-a", `expected org-a on host A, got ${a}`);
  assert(a !== "org-b", "must never leak the tenant-B org on host A");

  console.log("[2] host tenant B -> the tenant-B org ...");
  assert(
    selectHostOrg(MEMBERSHIPS, "tenant-b") === "org-b",
    "expected org-b on host B",
  );

  console.log("[3] host tenant with no membership -> null (no access) ...");
  assert(
    selectHostOrg(MEMBERSHIPS, "tenant-c") === null,
    "expected null when the user has no org in the host tenant",
  );

  console.log("[4] single-tenant user is unaffected ...");
  const solo: MembershipRow[] = [
    { organizationId: "org-solo", orgTenantId: "tenant-a" },
  ];
  assert(selectHostOrg(solo, "tenant-a") === "org-solo", "solo host A");
  assert(selectHostOrg(solo, "tenant-b") === null, "solo has no tenant-B org");

  console.log(
    "[5] deterministic pick when multiple host-tenant orgs exist ...",
  );
  const many: MembershipRow[] = [
    { organizationId: "org-z", orgTenantId: "tenant-a" },
    { organizationId: "org-m", orgTenantId: "tenant-a" },
  ];
  assert(selectHostOrg(many, "tenant-a") === "org-m", "sorted-first is stable");

  console.log("");
  console.log("OK - tenant-org-isolation smoke");
}

main();
