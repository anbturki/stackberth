// Smoke for the tenant-facing workspace-limits view (toWorkspaceLimits). The
// product view a tenant/agent reads (get_workspace_limits MCP tool + GET
// /api/workspace/limits) must expose the plan ceiling in product vocabulary
// only - never the k8s ResourceQuota nouns (requestsCpu/limitsMemory/pods/pvcs)
// or the millicore "m" CPU notation. Pure (no network/DB), always runs.

import {
  CLUSTER_TIER,
  toWorkspaceLimits,
} from "@aliturki/stackberth-common/schemas";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

// k8s / infra vocabulary that must never appear in the tenant-facing shape.
const INFRA_NOUNS =
  /requestscpu|limitsmemory|requestsmemory|requeststorage|\bpods\b|\bpvcs?\b|namespace|resourcequota|limitrange|millicore|"\d+m"/i;

function main() {
  console.log(
    "[1] hobby maps to the product envelope with vCPU (no millicores) ...",
  );
  const hobby = toWorkspaceLimits(CLUSTER_TIER.HOBBY);
  assert(hobby.plan === "hobby", "plan should be hobby");
  assert(
    hobby.workspace?.vcpu === 2,
    `hobby vcpu should be 2, got ${hobby.workspace?.vcpu}`,
  );
  assert(hobby.workspace?.memory === "4Gi", "hobby memory should be 4Gi");
  assert(hobby.workspace?.instances === 20, "hobby instances should be 20");
  assert(hobby.workspace?.volumes === 5, "hobby volumes should be 5");
  assert(hobby.workspace?.storage === "10Gi", "hobby storage should be 10Gi");
  assert(hobby.perApp?.maxVcpu === 4, "hobby per-app maxVcpu should be 4");
  assert(
    hobby.perApp?.maxMemory === "4Gi",
    "hobby per-app maxMemory should be 4Gi",
  );

  console.log("[2] pro maps to its larger envelope ...");
  const pro = toWorkspaceLimits(CLUSTER_TIER.PRO);
  assert(
    pro.workspace?.vcpu === 8,
    `pro vcpu should be 8, got ${pro.workspace?.vcpu}`,
  );
  assert(pro.workspace?.instances === 100, "pro instances should be 100");
  assert(pro.perApp?.maxVcpu === 16, "pro per-app maxVcpu should be 16");

  console.log("[3] an unsized plan yields the plan id with null envelopes ...");
  const dedicated = toWorkspaceLimits(CLUSTER_TIER.DEDICATED);
  assert(dedicated.plan === "dedicated", "unsized plan keeps its id");
  assert(dedicated.workspace === null, "unsized workspace envelope is null");
  assert(dedicated.perApp === null, "unsized per-app envelope is null");

  console.log("[4] the serialized view carries no k8s vocabulary ...");
  for (const tier of [CLUSTER_TIER.HOBBY, CLUSTER_TIER.PRO]) {
    const json = JSON.stringify(toWorkspaceLimits(tier));
    assert(
      !INFRA_NOUNS.test(json),
      `${tier} view leaked k8s vocabulary: ${json}`,
    );
  }

  console.log("");
  console.log("OK - workspace-limits smoke");
}

main();
