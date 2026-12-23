// Input to the manifest synthesizers. Mirrors the fields the build
// orchestrator and the deploy creator already have on hand: service row
// + cluster identity + deploy-event identity + the image to run.
//
// Kept as a flat record (not the live DB rows) so the synthesizers are
// pure functions over a stable contract, testable without a DB.

import type { NetworkScope } from "@aliturki/stackberth-common/schemas";

export type ProbeShape = {
  // HTTP path; when set, synth emits httpGet probe. Falls back to
  // tcpSocket when omitted (apps that don't expose /health).
  path?: string;
  initialDelaySeconds?: number;
  periodSeconds?: number;
  timeoutSeconds?: number;
  failureThreshold?: number;
  successThreshold?: number;
};

export type ServiceManifestInput = {
  // Identity. serviceId is the cuid2; serviceSlug is the URL-safe
  // human-readable variant used in K8s names + Ingress hosts.
  serviceId: string;
  serviceSlug: string;
  organizationId: string;
  organizationSlug: string;

  // Target. namespace is the K8s ns inside the tenant vCluster where
  // the workload lands; conventionally "default".
  namespace: string;

  // Unified reachability. Drives the ingress gate (public only) and whether
  // a workspace reach NetworkPolicy is applied (workspace only). See
  // NETWORK_SCOPES in @aliturki/stackberth-common.
  networkScope: NetworkScope;

  // Image. Set by a successful build_job push.
  imageRef: string;

  // Container shape.
  port: number;
  replicas?: number;
  // Plain string env. Tenant-managed env vars live encrypted in the
  // console DB (service_env_var); the deploy intent decrypts at apply
  // time and passes them here.
  env?: Record<string, string>;

  // Env Secret. When non-empty, synthesizeEnvSecret emits a Secret CR
  // and synthesizeDeployment wires envFrom to it (so app gets every
  // key as an env var). Naming is deterministic via envSecretName().
  envSecret?: Record<string, string>;

  // Resource sizing. Mirrors the base-service chart defaults; the
  // orchestrator can override later for ML/uv-worker shapes per memory
  // `[ml-worker-chart-overrides]`.
  resources?: {
    cpu?: string;
    // Memory request == limit at synth (tenant LimitRange ratio invariant).
    memory?: string;
  };

  // Horizontal Pod Autoscaler. When set, synthesizeHpa emits an HPA CR
  // targeting this Deployment; absent means no HPA + Deployment replicas
  // are authoritative.
  autoscaling?: {
    minReplicas: number;
    maxReplicas: number;
    targetCpuPercent: number;
  };

  // PodDisruptionBudget. When set, synthesizePdb emits a PDB that keeps
  // minAvailable pods up during voluntary disruptions (node drains).
  pdb?: {
    minAvailable: number;
  };

  // Scale-to-zero via the KEDA HTTP add-on. When true on a public service,
  // the synth suppresses the CPU HPA (KEDA owns replicas), routes the Ingress
  // through a KEDA-interceptor ExternalName bridge, and emits an
  // HTTPScaledObject with minReplicas 0. See http-scaled-object.ts.
  scaleToZero?: boolean;

  // Spend-cap pause. When true the Deployment is pinned to 0
  // replicas and the caller drops autoscaling/scaleToZero/pdb, so apply prunes
  // the HPA + HTTPScaledObject (nothing scales it back up) and the workload
  // stops. Wins over every replica source.
  paused?: boolean;

  // Probes. Both optional; defaults give TCP-only probes against the
  // service port (works for any TCP-accepting app). Set `path` on
  // either to upgrade to httpGet against /health-style endpoints.
  probes?: {
    liveness?: ProbeShape;
    readiness?: ProbeShape;
  };

  // Ingress. Host is fully-qualified; the synthesizer doesn't compose
  // it from slugs - that's the caller's responsibility so custom
  // domains (B11) just pass a different host.
  ingress: {
    enabled: boolean;
    host: string;
    // True when the host is covered by the cluster's wildcard default cert
    // (Traefik TLSStore `default`). Then no per-host cert is issued: the
    // Ingress omits the cert-manager annotation and names no TLS secret, so
    // Traefik serves the wildcard from the first request - no issuance-window
    // gap where a brand-new host shows the self-signed default. Set for
    // default-domain app hosts (`*.<tenant>.example.com`). Custom BYO
    // domains leave this false and get a per-host cert via clusterIssuer.
    wildcardCovered?: boolean;
    // ClusterIssuer for cert-manager DNS-01. Defaults to letsencrypt
    // via Cloudflare DNS; Route53-hosted domains can pass a different
    // issuer when they wire custom domains. Only used when the host is not
    // wildcardCovered.
    clusterIssuer?: string;
    // BYO custom domain (exact host). Emitted as a second Ingress rule + TLS
    // entry alongside the primary app host. Cloudflare-for-SaaS edge-terminates
    // client TLS for it in tunnel mode, so the origin needs no LE cert: it
    // rides the wildcard-style TLS (router.tls, no secret), never cert-manager.
    // Set only once the domain is verified (status active); never route an
    // unverified host.
    customHost?: string;
    // IngressClass on the target cluster. Comes from the cluster row
    // (per-cluster, not a global default); must match a class that exists on
    // the cluster's host controller.
    ingressClassName: string;
  };

  // ImagePullSecret name inside the target ns. The orchestrator (or a
  // sibling sync worker) creates the Secret out-of-band; the synthesizer
  // just references it. Optional - registries with public packages
  // skip it.
  imagePullSecretName?: string;
};

// Deterministic env Secret name. Used by both synthesizeEnvSecret (the
// metadata.name on the Secret CR) and synthesizeDeployment (the
// envFrom.secretRef). Keep stable so re-deploys upsert the same Secret.
export function envSecretName(serviceSlug: string): string {
  return `${serviceSlug}-env`;
}
