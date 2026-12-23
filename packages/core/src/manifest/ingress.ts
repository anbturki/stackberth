// Synthesize an Ingress for a managed-build service. Wildcard-covered hosts
// serve the cluster's wildcard default cert (no per-host cert-manager cert);
// other hosts get a per-host cert via the cert-manager annotation.
// ingressClassName comes from the cluster row (per-cluster) and must match a
// controller on the target cluster.

import { CLUSTER_ISSUERS } from "@aliturki/stackberth-common/constants";
import type {
  V1Ingress,
  V1IngressBackend,
  V1IngressRule,
  V1IngressTLS,
} from "@kubernetes/client-node";
import {
  interceptorExternalNameSvcName,
  KEDA_INTERCEPTOR_PROXY_PORT,
} from "./http-scaled-object";
import { serviceLabels } from "./labels";
import type { ServiceManifestInput } from "./types";

// Safe fallback only: httpProd is the issuer cert-manager ALWAYS installs, so a
// caller that omits `clusterIssuer` never references a missing one. Real deploys
// pass an explicit issuer resolved from cluster state (defaultClusterIssuer in
// apps/api) - DNS-01 when a CF token is wired, since a multi-node Traefik
// DaemonSet can't route the HTTP-01 self-check to the solver Pod.
const DEFAULT_CLUSTER_ISSUER = CLUSTER_ISSUERS.httpProd;

export function synthesizeIngress(
  input: ServiceManifestInput,
): V1Ingress | null {
  if (!input.ingress.enabled) return null;
  const ingressClass = input.ingress.ingressClassName;
  const wildcardCovered = input.ingress.wildcardCovered === true;

  const annotations: Record<string, string> = {
    "external-dns.alpha.kubernetes.io/hostname": input.ingress.host,
  };
  // For wildcard-covered hosts we name NO TLS secret and enable TLS via the
  // Traefik router.tls annotation (the documented way to turn on TLS for an
  // Ingress router - `spec.tls` only selects which cert to load). With no
  // per-host secret, Traefik serves the cluster's wildcard default cert from
  // the first request - no issuance window. Custom domains name a per-host
  // secret that cert-manager fills via the ClusterIssuer annotation instead.
  const tls: V1IngressTLS[] = wildcardCovered
    ? [{ hosts: [input.ingress.host] }]
    : [{ hosts: [input.ingress.host], secretName: `${input.serviceSlug}-tls` }];
  if (wildcardCovered) {
    annotations["traefik.ingress.kubernetes.io/router.tls"] = "true";
  } else {
    annotations["cert-manager.io/cluster-issuer"] =
      input.ingress.clusterIssuer ?? DEFAULT_CLUSTER_ISSUER;
  }

  // Under scale-to-zero, the Ingress must hand traffic to the KEDA
  // interceptor (via the same-namespace ExternalName bridge) instead of the
  // app's ClusterIP Service, so a request can wake a pod scaled to zero.
  // ingress.enabled is already true here (early-returned above otherwise).
  const backend: V1IngressBackend =
    input.scaleToZero === true
      ? {
          service: {
            name: interceptorExternalNameSvcName(input.serviceSlug),
            port: { number: KEDA_INTERCEPTOR_PROXY_PORT },
          },
        }
      : {
          service: { name: input.serviceSlug, port: { number: 80 } },
        };

  const rules: V1IngressRule[] = [exactHostRule(input.ingress.host, backend)];

  const customHost = input.ingress.customHost;
  if (customHost) {
    // Edge-terminated by Cloudflare-for-SaaS in tunnel mode, so the origin
    // needs no LE cert for it: it rides the wildcard-style TLS (router.tls, no
    // secret) exactly like a wildcard-covered host. Exact-host only, no
    // wildcard. Emitted only once the domain is verified (caller gates on it).
    annotations["traefik.ingress.kubernetes.io/router.tls"] = "true";
    tls.push({ hosts: [customHost] });
    rules.push(exactHostRule(customHost, backend));
  }

  return {
    apiVersion: "networking.k8s.io/v1",
    kind: "Ingress",
    metadata: {
      name: input.serviceSlug,
      namespace: input.namespace,
      labels: serviceLabels(input),
      annotations,
    },
    spec: {
      ingressClassName: ingressClass,
      tls,
      rules,
    },
  };
}

function exactHostRule(host: string, backend: V1IngressBackend): V1IngressRule {
  return {
    host,
    http: { paths: [{ path: "/", pathType: "Prefix", backend }] },
  };
}
