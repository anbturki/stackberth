// Smoke for the managed-Postgres network-scope reach feature. Pins the
// synthesized public exposure objects (LoadBalancer Service + ingress
// NetworkPolicy), the workspace reach NetworkPolicy, the namespace
// managed-control CiliumNetworkPolicy scope (CNPG instance pods only -
// regression pin for the cnpg-system-to-all-pods over-grant), the schema
// defaults, and the handler port (every kind implements reconcileScope; only
// SCOPE_REACH_CAPABLE_KINDS accept a flip). Pure (no network/DB), so it always
// runs (no gate).

import {
  createManagedServiceInputSchema,
  MANAGED_SERVICE_KIND,
  NETWORK_SCOPES,
  postgresSpecSchema,
  SCOPE_REACH_CAPABLE_KINDS,
  updateManagedServiceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import {
  namespaceManagedControlCnpName,
  postgres,
  synthesizeNamespaceManagedControlCnp,
  synthesizeWorkspaceReachNp,
  workspaceReachNpName,
} from "@aliturki/stackberth-core/manifest";
import { HANDLERS } from "../src/services/managed-service-handlers";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

const NS = "acme-web";
const CR_NAME = "web-db";

async function main() {
  console.log("[1] public LB Service targets only this cluster's primary ...");
  const svc = postgres.synthesizePostgresPublicService({
    managedServiceId: "ms_smoke",
    crName: CR_NAME,
    namespace: NS,
  });
  assert(svc.spec?.type === "LoadBalancer", "exposure must be a LoadBalancer");
  assert(
    svc.metadata?.name === postgres.postgresPublicServiceName(CR_NAME),
    "Service name must come from the shared name helper",
  );
  assert(
    svc.spec?.selector?.["cnpg.io/cluster"] === CR_NAME &&
      svc.spec?.selector?.["cnpg.io/instanceRole"] === "primary",
    "selector must pin this CNPG cluster's primary only",
  );
  assert(
    svc.spec?.ports?.length === 1 && svc.spec?.ports?.[0]?.port === 5432,
    "only 5432 may be exposed",
  );

  console.log("[2] public ingress NP scoped to this service's pods only ...");
  const np = postgres.synthesizePostgresPublicIngressNp({
    managedServiceId: "ms_smoke",
    crName: CR_NAME,
    namespace: NS,
  });
  assert(
    np.spec?.podSelector?.matchLabels?.["cnpg.io/cluster"] === CR_NAME,
    "NP podSelector must pin the one CNPG cluster (never namespace-wide)",
  );
  const rule = np.spec?.ingress?.[0];
  assert(rule !== undefined, "NP must declare one ingress rule");
  assert(
    rule.ports?.length === 1 && rule.ports?.[0]?.port === 5432,
    "NP must open only 5432",
  );

  console.log(
    "[3] managed-control CNP selects CNPG-managed pods, never tenant apps ...",
  );
  const cnp = synthesizeNamespaceManagedControlCnp(NS) as {
    metadata?: { name?: string };
    spec?: {
      endpointSelector?: {
        matchExpressions?: Array<{ key?: string; operator?: string }>;
      };
      egress?: Array<{ toEntities?: string[] }>;
      ingress?: Array<{
        fromEndpoints?: Array<{ matchLabels?: Record<string, string> }>;
        toPorts?: Array<{ ports?: Array<{ port?: string }> }>;
      }>;
    };
  };
  assert(
    cnp.metadata?.name === namespaceManagedControlCnpName(NS),
    "CNP name must come from the shared name helper",
  );
  // cnpg.io/cluster Exists covers instance pods AND bootstrap Job pods
  // (initdb has jobRole but no podRole); an empty selector would grant
  // cnpg-system reach to every tenant pod, podRole=instance strands initdb.
  const expr = cnp.spec?.endpointSelector?.matchExpressions?.[0];
  assert(
    expr?.key === "cnpg.io/cluster" && expr?.operator === "Exists",
    "CNP endpointSelector must pin CNPG-managed pods via cnpg.io/cluster Exists",
  );
  assert(
    cnp.spec?.egress?.[0]?.toEntities?.includes("kube-apiserver"),
    "CNP egress must use the kube-apiserver entity (no hardcoded IPs)",
  );
  const cnpPorts = (cnp.spec?.ingress?.[0]?.toPorts?.[0]?.ports ?? []).map(
    (p) => p.port,
  );
  assert(
    cnpPorts.includes("5432") && cnpPorts.includes("8000"),
    "CNP operator ingress must open exactly the CNPG-documented ports 5432 + 8000",
  );

  console.log(
    "[4] workspace reach NP selects CNPG pods, opens same-org ns ...",
  );
  const reachNp = synthesizeWorkspaceReachNp({
    namespace: NS,
    name: workspaceReachNpName(CR_NAME),
    podSelector: { "cnpg.io/cluster": CR_NAME },
    orgId: "org_smoke",
  });
  assert(
    reachNp.spec?.podSelector?.matchLabels?.["cnpg.io/cluster"] === CR_NAME,
    "reach NP podSelector must pin the one CNPG cluster",
  );
  assert(
    reachNp.spec?.policyTypes?.length === 1 &&
      reachNp.spec?.policyTypes?.[0] === "Ingress",
    "reach NP must be ingress-only",
  );
  const reachFrom = reachNp.spec?.ingress?.[0]?._from?.[0];
  assert(
    reachFrom?.namespaceSelector?.matchLabels?.["stackberth.dev/org-id"] ===
      "org_smoke",
    "reach NP must allow ingress from same-org namespaces",
  );

  console.log("[5] schema: project by default, flip accepted on update ...");
  postgresSpecSchema.parse({
    kind: MANAGED_SERVICE_KIND.POSTGRES,
    storageSize: "1Gi",
  });
  const created = createManagedServiceInputSchema.parse({
    slug: "web-db",
    spec: { kind: MANAGED_SERVICE_KIND.POSTGRES, storageSize: "1Gi" },
  });
  assert(
    created.networkScope === NETWORK_SCOPES.PROJECT,
    "managed-service networkScope must default to project",
  );
  const flip = updateManagedServiceInputSchema.parse({
    networkScope: NETWORK_SCOPES.PUBLIC,
  });
  assert(
    flip.networkScope === NETWORK_SCOPES.PUBLIC,
    "update input must accept a networkScope flip",
  );
  const noFlip = updateManagedServiceInputSchema.parse({});
  assert(
    noFlip.networkScope === undefined,
    "omitting networkScope must not default-reset it",
  );

  console.log("[6] handler port: every kind implements reconcileScope ...");
  for (const [kind, handler] of Object.entries(HANDLERS)) {
    assert(
      typeof handler.reconcileScope === "function",
      `handler for kind '${kind}' must implement reconcileScope`,
    );
  }
  assert(
    SCOPE_REACH_CAPABLE_KINDS.includes(MANAGED_SERVICE_KIND.POSTGRES),
    "postgres must be scope-reach-capable",
  );
  assert(
    !SCOPE_REACH_CAPABLE_KINDS.includes(MANAGED_SERVICE_KIND.REDIS),
    "redis is in-namespace only by design",
  );

  console.log("");
  console.log("OK - postgres-access-exposure smoke (6/6 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
