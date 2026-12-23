import {
  CLUSTER_ISSUERS,
  INGRESS_CLASS,
} from "@aliturki/stackberth-common/constants";
import { tenantsRepository } from "@aliturki/stackberth-db";
import { tenantAppWildcardHost } from "../host-cluster-app-dns.service";
import type {
  AddonExtraManifests,
  AddonInstaller,
  AddonPreInstallSecret,
} from "./types";

const CHART_VERSION = "v1.20.2";
const RELEASE_NAME = "cert-manager";
const NAMESPACE = "cert-manager";
// ACME HTTP-01 solver routes through the cluster's bringup ingress controller
// (Traefik hostNetwork), which serves the challenge on :80 with no redirect.
const SOLVER_INGRESS_CLASS = INGRESS_CLASS.traefik;

const LE_PROD_DIRECTORY = "https://acme-v02.api.letsencrypt.org/directory";
const LE_STAGING_DIRECTORY =
  "https://acme-staging-v02.api.letsencrypt.org/directory";

// CF token Secret the DNS-01 solver reads. Created by preInstallSecretsTemplate
// in the cert-manager namespace; the issuer references it via apiTokenSecretRef.
const CF_TOKEN_SECRET_NAME = "cloudflare-api-token";
const CF_TOKEN_SECRET_KEY = "api-token";

// Traefik (installed by install.sh stage_traefik_install) owns ingress TLS. A
// single wildcard cert for the tenant's app zone, set as Traefik's default
// certificate, means every brand-new app host serves valid TLS the instant its
// wildcard DNS resolves - no per-host issuance gap where Traefik would serve its
// self-signed default ("connection not private"). Needs DNS-01 (only it issues
// wildcards) so it renders only when dns01 is on. The TLSStore must be named
// `default` and live in Traefik's namespace, referencing a secret there.
const TRAEFIK_NAMESPACE = "traefik";
const WILDCARD_TLS_SECRET_NAME = "app-wildcard-tls";

// Strict-by-design: rejects whitespace, comments, newlines, anything that
// could break out of the YAML string. Matches the conservative production
// rule SES/Mailgun apply when they reject email at ingest.
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export const certManagerInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: "https://charts.jetstack.io",
  chartName: "cert-manager",
  chartVersion: CHART_VERSION,
  defaultValues: {
    // v1.20 split CRD opt-in from the legacy installCRDs flag.
    crds: { enabled: true },
    // DNS-01 self-check must query PUBLIC resolvers directly, not the cluster
    // DNS. cert-manager defaults to the pod resolver (CoreDNS -> node
    // resolv.conf); if the node's resolver can't answer the public zone's SOA
    // (e.g. systemd-resolved, split-horizon, or a Tailscale-managed resolver),
    // the `_acme-challenge.<zone>` SOA tree-walk fails ("Could not find the SOA
    // record ... using nameservers [10.43.0.10:53]") and wildcard app certs
    // never issue. Forcing public recursive nameservers makes issuance robust
    // regardless of node DNS. Pairs with --accept-dns=false on the nodes
    // (install.sh/join.sh) which keeps general cluster DNS public-capable.
    dns01RecursiveNameservers: "1.1.1.1:53,8.8.8.8:53",
    dns01RecursiveNameserversOnly: true,
  },
  // The tenant's app wildcard (`*.<tenant>.example.com`, or `*.example.com`
  // for the platform tenant) drives the default-cert wildcard below. Resolved
  // per cluster from its tenant so external tenants get their own scoped wildcard.
  async provision(hostCluster): Promise<Record<string, unknown>> {
    const tenant = await tenantsRepository.getById(hostCluster.tenantId);
    if (!tenant) {
      throw new Error("cert-manager addon: host cluster tenant not found");
    }
    return { appWildcardHost: tenantAppWildcardHost(tenant) };
  },
  // cloudflareApiToken is a raw credential: stripped from the persisted row and
  // the chart values, surfaced only to preInstallSecretsTemplate (the CF Secret).
  secretKeys: ["cloudflareApiToken"],
  // acmeEmail + dns01 + appWildcardHost drive the ClusterIssuer / wildcard YAML
  // below, not the chart - the chart's strict values.schema.json rejects them as
  // unknown properties. dns01 is a non-secret flag (token presence) so
  // extraManifestsTemplate, which never sees secretKeys, knows whether to render
  // the DNS-01 issuers + wildcard default cert.
  templateInputKeys: ["acmeEmail", "dns01", "appWildcardHost"],
  extraManifestsTemplate(values): AddonExtraManifests {
    const email = values.acmeEmail;
    if (typeof email !== "string" || !EMAIL_RE.test(email)) {
      throw new Error(
        "cert-manager addon requires valuesOverride.acmeEmail (RFC-shaped email) " +
          "for Let's Encrypt account registration",
      );
    }
    const dns01 = values.dns01 === true;
    const wildcardHost = values.appWildcardHost;
    let yaml = renderClusterIssuers(email, dns01);
    // Wildcard needs DNS-01 (HTTP-01 can't validate a wildcard), so only when
    // dns01 is on and we resolved the tenant's app wildcard.
    if (dns01 && typeof wildcardHost === "string" && wildcardHost.length > 0) {
      yaml += renderWildcardDefaultTls(wildcardHost);
    }
    return {
      yaml,
      // Webhook is the validating admission gate for ClusterIssuer; without
      // this wait the apply races and dies with "no endpoints available".
      waitFor:
        "--for=condition=Available --timeout=180s " +
        "-n cert-manager deployment/cert-manager-webhook",
    };
  },
  preInstallSecretsTemplate(values): AddonPreInstallSecret[] {
    const token = values.cloudflareApiToken;
    if (typeof token !== "string" || token.trim().length === 0) return [];
    return [
      {
        name: CF_TOKEN_SECRET_NAME,
        namespace: NAMESPACE,
        stringData: { [CF_TOKEN_SECRET_KEY]: token },
      },
    ];
  },
};

const HTTP01_SOLVER = `    solvers:
      - http01:
          ingress:
            ingressClassName: ${SOLVER_INGRESS_CLASS}`;

// Token-only Cloudflare solver: no email field (that is the legacy API-Key
// shape). No dnsZones selector - the issuer carries a single solver, so it
// applies to every cert that references it, and cert-manager locates the CF
// zone itself. Token needs Zone:DNS:Edit + Zone:Zone:Read on the app zone.
const DNS01_SOLVER = `    solvers:
      - dns01:
          cloudflare:
            apiTokenSecretRef:
              name: ${CF_TOKEN_SECRET_NAME}
              key: ${CF_TOKEN_SECRET_KEY}`;

function acmeIssuer(
  name: string,
  directory: string,
  email: string,
  solver: string,
): string {
  return `---
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: ${name}
spec:
  acme:
    server: ${directory}
    email: ${email}
    privateKeySecretRef:
      name: ${name}-account-key
${solver}`;
}

// Wildcard cert for the tenant's app zone + Traefik default TLSStore. host is
// YAML-quoted because a scalar starting with `*` is otherwise parsed as an
// alias. Issued by the prod DNS-01 issuer (rendered above when dns01 is on).
function renderWildcardDefaultTls(host: string): string {
  return `---
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: app-wildcard
  namespace: ${TRAEFIK_NAMESPACE}
spec:
  secretName: ${WILDCARD_TLS_SECRET_NAME}
  issuerRef:
    name: ${CLUSTER_ISSUERS.dnsProd}
    kind: ClusterIssuer
  commonName: "${host}"
  dnsNames:
    - "${host}"
---
apiVersion: traefik.io/v1alpha1
kind: TLSStore
metadata:
  name: default
  namespace: ${TRAEFIK_NAMESPACE}
spec:
  defaultCertificate:
    secretName: ${WILDCARD_TLS_SECRET_NAME}
`;
}

function renderClusterIssuers(email: string, dns01: boolean): string {
  const issuers = [
    acmeIssuer(
      CLUSTER_ISSUERS.httpStaging,
      LE_STAGING_DIRECTORY,
      email,
      HTTP01_SOLVER,
    ),
    acmeIssuer(
      CLUSTER_ISSUERS.httpProd,
      LE_PROD_DIRECTORY,
      email,
      HTTP01_SOLVER,
    ),
  ];
  if (dns01) {
    issuers.push(
      acmeIssuer(
        CLUSTER_ISSUERS.dnsStaging,
        LE_STAGING_DIRECTORY,
        email,
        DNS01_SOLVER,
      ),
      acmeIssuer(
        CLUSTER_ISSUERS.dnsProd,
        LE_PROD_DIRECTORY,
        email,
        DNS01_SOLVER,
      ),
    );
  }
  return `${issuers.join("\n")}\n`;
}
