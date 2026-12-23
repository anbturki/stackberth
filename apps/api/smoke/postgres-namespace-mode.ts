// Smoke for namespace-mode managed Postgres (including LimitRange compatibility).
// The CNPG Cluster CR must land in the org-scoped namespace the deploy-target
// adapter resolves (not a legacy host namespace), and its pod must satisfy the
// namespace LimitRange's overcommit-CPU-never-memory invariant: memory
// request == limit, and no CPU limit unless the caller sets one. Pure (no
// network/DB), so it always runs (no gate).

import { postgres } from "@aliturki/stackberth-core/manifest";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

const NS = "acme-web";

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    managedServiceId: "ms_smoke",
    organizationId: "org_smoke",
    organizationSlug: "acme",
    projectSlug: "web",
    namespace: NS,
    name: "web-db",
    databaseName: "web",
    username: "web",
    credentialsSecretName: "web-db-credentials",
    postgresVersion: 17,
    instances: 1,
    storageSize: "1Gi",
    resources: {
      requestsCpu: "50m",
      limitsMemory: "512Mi",
    },
    extensions: [] as string[],
    parameters: {} as Record<string, string>,
    superuserAccess: false,
    ...overrides,
  };
}

async function main() {
  console.log(
    "[1] CNPG Cluster lands in the adapter-resolved org namespace ...",
  );
  const cr = postgres.synthesizeCnpgCluster(baseInput());
  assert(
    cr.apiVersion === "postgresql.cnpg.io/v1",
    "apiVersion must be CNPG v1",
  );
  assert(cr.kind === "Cluster", "kind must be Cluster");
  assert(
    cr.metadata.namespace === NS,
    `CR must land in the org namespace ${NS}, got ${cr.metadata.namespace}`,
  );

  console.log("[2] memory request == limit (maxLimitRequestRatio compat) ...");
  const res = cr.spec.resources;
  assert(res !== undefined, "CR must declare pod resources");
  assert(
    res.requests.memory === res.limits?.memory,
    `memory request must equal limit, got req=${res.requests.memory} limit=${res.limits?.memory}`,
  );
  assert(
    res.requests.memory === "512Mi",
    `memory request should track the limit (512Mi), got ${res.requests.memory}`,
  );

  console.log("[3] no CPU limit unless the caller sets one (burst) ...");
  assert(res.limits?.cpu === undefined, "no CPU limit when limitsCpu unset");
  const withCpu = postgres.synthesizeCnpgCluster(
    baseInput({
      resources: {
        requestsCpu: "50m",
        limitsCpu: "2",
        limitsMemory: "512Mi",
      },
    }),
  );
  assert(
    withCpu.spec.resources?.limits?.cpu === "2",
    "explicit limitsCpu must pass through",
  );

  console.log("");
  console.log("OK - postgres-namespace-mode smoke (3/3 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
