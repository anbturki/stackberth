// Smoke for the self-healing preference in selectHostOrg. The session's
// activeOrganizationId is only a preference: it's honored when it belongs to
// the host tenant, and IGNORED when it points at another tenant's org (the
// leak we're closing) or at nothing. Pure (no DB/network).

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

const MEMBERSHIPS: MembershipRow[] = [
  { organizationId: "org-a", orgTenantId: "tenant-a" },
  { organizationId: "org-b", orgTenantId: "tenant-b" },
];

function main() {
  console.log("[1] stale cross-tenant preference is ignored on host A ...");
  // activeOrganizationId = org-b (tenant B) while on host A -> must resolve to
  // org-a, never org-b. This is the exact cross-tenant leak.
  const healed = selectHostOrg(MEMBERSHIPS, "tenant-a", "org-b");
  assert(healed === "org-a", `stale B pref must heal to org-a, got ${healed}`);

  console.log(
    "[2] a valid host-tenant preference is kept (no behavior change) ...",
  );
  assert(
    selectHostOrg(MEMBERSHIPS, "tenant-a", "org-a") === "org-a",
    "valid preference should be preserved",
  );

  console.log("[3] a nonexistent preference heals to the host-tenant org ...");
  assert(
    selectHostOrg(MEMBERSHIPS, "tenant-a", "does-not-exist") === "org-a",
    "unknown preference should heal, not error",
  );

  console.log(
    "[4] null/undefined preference resolves to the host-tenant org ...",
  );
  assert(selectHostOrg(MEMBERSHIPS, "tenant-a", null) === "org-a", "null pref");
  assert(
    selectHostOrg(MEMBERSHIPS, "tenant-a", undefined) === "org-a",
    "undefined pref",
  );

  console.log(
    "[5] a preference can't conjure access to a tenant you're not in ...",
  );
  assert(
    selectHostOrg(MEMBERSHIPS, "tenant-c", "org-a") === null,
    "preference must not grant access on a tenant with no membership",
  );

  console.log("");
  console.log("OK - stale-active-org smoke");
}

main();
