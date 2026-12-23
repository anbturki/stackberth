// Smoke for build-path primitives. The host runs no ArgoCD, so the
// console SSA-applies the build namespace + quota/limits + PriorityClass +
// node-sysctl DaemonSet itself before the first build. This pins the manifest
// set the orchestrator applies: the right kinds, names, and namespace, and that
// an empty priority class drops the PriorityClass object (matching jobs.ts which
// omits priorityClassName). Pure (no network/DB), so it always runs (no gate).

import { k8s } from "@aliturki/stackberth-core/clients";

const { buildPrimitiveManifests } = k8s;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

const NS = "stackberth-builds";
const MEM = {
  registryNamespace: "stackberth-registry",
  memoryRequest: "1Gi",
  memoryLimit: "6Gi",
  maxConcurrentBuilds: 2,
};

function kindsOf(objs: ReturnType<typeof buildPrimitiveManifests>): string[] {
  return objs.map((o) => o.kind ?? "?");
}

async function main() {
  console.log(
    "[1] with a priority class -> all 5 primitives, correct names ...",
  );
  const full = buildPrimitiveManifests({
    namespace: NS,
    priorityClassName: "stackberth-build",
    ...MEM,
  });
  const kinds = kindsOf(full);
  for (const want of [
    "Namespace",
    "ResourceQuota",
    "LimitRange",
    "DaemonSet",
    "PriorityClass",
  ]) {
    assert(
      kinds.includes(want),
      `expected a ${want}, got [${kinds.join(", ")}]`,
    );
  }

  const ns = full.find((o) => o.kind === "Namespace");
  assert(ns?.metadata?.name === NS, `namespace name should be ${NS}`);

  const quota = full.find((o) => o.kind === "ResourceQuota");
  assert(
    quota?.metadata?.namespace === NS,
    "ResourceQuota must live in the build namespace",
  );

  const pc = full.find((o) => o.kind === "PriorityClass");
  assert(
    pc?.metadata?.name === "stackberth-build",
    "PriorityClass name must equal the configured class",
  );

  const ds = full.find((o) => o.kind === "DaemonSet");
  assert(
    ds?.metadata?.namespace === "kube-system",
    "node-sysctl DaemonSet must live in kube-system",
  );

  console.log(
    "[2] empty priority class -> PriorityClass object is dropped ...",
  );
  const noPc = buildPrimitiveManifests({
    namespace: NS,
    priorityClassName: "",
    ...MEM,
  });
  assert(
    !kindsOf(noPc).includes("PriorityClass"),
    "empty priorityClassName must not synthesize a PriorityClass",
  );
  assert(
    noPc.length === 5,
    `expected 5 objects without a class, got ${noPc.length}`,
  );

  console.log(
    "[3] guardrails derive from the memory config (never tighter than a pod) ...",
  );
  const quotaHard = (quota?.spec as { hard?: Record<string, string> })?.hard;
  assert(
    quotaHard?.["limits.memory"] === "12288Mi",
    `quota limits.memory should be 6Gi x 2 = 12288Mi, got ${quotaHard?.["limits.memory"]}`,
  );
  assert(
    quotaHard?.["requests.memory"] === "2048Mi",
    `quota requests.memory should be 1Gi x 2 = 2048Mi, got ${quotaHard?.["requests.memory"]}`,
  );
  const lr = full.find((o) => o.kind === "LimitRange");
  const bound = (
    lr?.spec as { limits?: Array<{ max?: Record<string, string> }> }
  )?.limits?.[0]?.max?.memory;
  assert(
    bound === MEM.memoryLimit,
    `LimitRange max.memory must equal the per-pod limit ${MEM.memoryLimit}, got ${bound}`,
  );

  console.log("");
  console.log("OK - build-primitives smoke (3/3 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
