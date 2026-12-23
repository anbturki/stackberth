// Smoke for per-cluster ingress class. The deploy path reads
// cluster.ingressClassName (per-cluster column) and passes it to
// synthesizeIngress, which previously fell back to a global config default.
// This pins that the synthesized Ingress carries whatever class the cluster
// row declares - for example traefik or cilium.
// Pure (no network/DB), so it always runs (no env gate).

import { INGRESS_CLASS } from "@aliturki/stackberth-common/constants";
import { synthesizeIngress } from "@aliturki/stackberth-core/manifest";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function inputFor(ingressClassName: string) {
  return {
    serviceId: "svc_smoke",
    serviceSlug: "smoke",
    organizationId: "org_smoke",
    organizationSlug: "smoke-org",
    namespace: "default",
    imageRef: "registry.example/smoke:latest",
    port: 3000,
    ingress: {
      enabled: true,
      host: "smoke.example.test",
      ingressClassName,
    },
  };
}

async function main() {
  console.log("[1] traefik cluster -> Ingress carries traefik class ...");
  const traefik = synthesizeIngress(inputFor(INGRESS_CLASS.traefik));
  assert(traefik !== null, "expected an Ingress when enabled");
  assert(
    traefik.spec?.ingressClassName === INGRESS_CLASS.traefik,
    `want traefik, got ${traefik.spec?.ingressClassName}`,
  );

  console.log("[2] cilium cluster -> Ingress carries cilium class ...");
  const cilium = synthesizeIngress(inputFor(INGRESS_CLASS.cilium));
  assert(cilium !== null, "expected an Ingress when enabled");
  assert(
    cilium.spec?.ingressClassName === INGRESS_CLASS.cilium,
    `want cilium, got ${cilium.spec?.ingressClassName}`,
  );

  console.log("[3] disabled ingress -> no Ingress synthesized ...");
  const off = synthesizeIngress({
    ...inputFor(INGRESS_CLASS.cilium),
    ingress: {
      enabled: false,
      host: "",
      ingressClassName: INGRESS_CLASS.cilium,
    },
  });
  assert(off === null, "disabled ingress must synthesize nothing");

  console.log(
    "[4] non-wildcard host -> per-host cert (secret + cert-manager annotation) ...",
  );
  const perHost = synthesizeIngress(inputFor(INGRESS_CLASS.traefik));
  assert(perHost !== null, "expected an Ingress when enabled");
  assert(
    perHost.spec?.tls?.[0]?.secretName === "smoke-tls",
    `want per-host secret smoke-tls, got ${perHost.spec?.tls?.[0]?.secretName}`,
  );
  assert(
    typeof perHost.metadata?.annotations?.["cert-manager.io/cluster-issuer"] ===
      "string",
    "per-host Ingress must carry the cert-manager cluster-issuer annotation",
  );
  assert(
    perHost.metadata?.annotations?.[
      "traefik.ingress.kubernetes.io/router.tls"
    ] === undefined,
    "per-host Ingress must not set the router.tls annotation",
  );

  console.log(
    "[5] wildcard-covered host -> no per-host secret, router.tls enabled, no cert-manager ...",
  );
  const wildcard = synthesizeIngress({
    ...inputFor(INGRESS_CLASS.traefik),
    ingress: {
      enabled: true,
      host: "smoke.example.test",
      ingressClassName: INGRESS_CLASS.traefik,
      wildcardCovered: true,
    },
  });
  assert(wildcard !== null, "expected an Ingress when enabled");
  assert(
    wildcard.spec?.tls?.[0]?.secretName === undefined,
    `wildcard-covered host must name no TLS secret, got ${wildcard.spec?.tls?.[0]?.secretName}`,
  );
  assert(
    wildcard.spec?.tls?.[0]?.hosts?.[0] === "smoke.example.test",
    "wildcard-covered tls entry must still declare the host (websecure routing)",
  );
  assert(
    wildcard.metadata?.annotations?.[
      "traefik.ingress.kubernetes.io/router.tls"
    ] === "true",
    "wildcard-covered Ingress must enable TLS via the router.tls annotation",
  );
  assert(
    wildcard.metadata?.annotations?.["cert-manager.io/cluster-issuer"] ===
      undefined,
    "wildcard-covered Ingress must not request a per-host cert-manager cert",
  );

  console.log("");
  console.log("OK - ingress-class smoke (5/5 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
