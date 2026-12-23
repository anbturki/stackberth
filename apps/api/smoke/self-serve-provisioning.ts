// Smoke for the per-tenant self-serve provisioning gate (mayProvisionOrg). A
// user with no org on a host tenant is auto-provisioned one only when that
// tenant allows self-serve; otherwise it's operator/invite-only. Pure.

import { mayProvisionOrg } from "@aliturki/stackberth-auth/org-resolution";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function main() {
  console.log("[1] self-serve ON -> may provision ...");
  assert(mayProvisionOrg(true) === true, "flag true should allow provisioning");

  console.log("[2] self-serve OFF (default) -> gated, may not provision ...");
  assert(
    mayProvisionOrg(false) === false,
    "flag false should block provisioning (operator/invite-only)",
  );

  console.log("");
  console.log("OK - self-serve-provisioning smoke");
}

main();
