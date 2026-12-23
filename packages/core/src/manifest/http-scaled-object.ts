// Scale-to-zero synthesis for the KEDA HTTP add-on. A public service with
// scaleToZero=true gets two extra objects in its namespace:
//
//   1. An HTTPScaledObject (http.keda.sh/v1alpha1) that lets KEDA drive the
//      Deployment between 0 and N replicas off pending HTTP requests, routing
//      by the Ingress host.
//   2. An ExternalName Service bridging into the interceptor proxy, which
//      lives in the `keda` namespace. An Ingress backend must be a Service in
//      the Ingress's own namespace, so this ExternalName is the documented
//      cross-namespace hop (KEDA "Configure Ingress" guide): the Ingress
//      points here, and this forwards to the interceptor, which holds the
//      request open during a cold start and forwards once a pod is ready.
//
// Pure functions: no DB, no K8s API. Caller applies the result.

import type { V1Service } from "@kubernetes/client-node";
import { serviceLabels } from "./labels";
import type { ServiceManifestInput } from "./types";

// The interceptor proxy Service installed by the keda-add-ons-http chart
// (release keda-add-ons-http) in the keda namespace, on its default port.
export const KEDA_INTERCEPTOR_PROXY_FQDN =
  "keda-add-ons-http-interceptor-proxy.keda.svc.cluster.local";
export const KEDA_INTERCEPTOR_PROXY_PORT = 8080;

const SCALE_TO_ZERO_MIN_REPLICAS = 0;
const SCALE_TO_ZERO_MAX_REPLICAS = 5;
const SCALE_TO_ZERO_SCALEDOWN_PERIOD_SECONDS = 300;

// The app's ClusterIP Service exposes port 80 (see synthesizeService); the
// interceptor forwards decoded requests there.
const APP_SERVICE_PORT = 80;

type HttpScaledObject = {
  apiVersion: "http.keda.sh/v1alpha1";
  kind: "HTTPScaledObject";
  metadata: {
    name: string;
    namespace: string;
    labels: Record<string, string>;
  };
  spec: {
    hosts: string[];
    scaleTargetRef: {
      name: string;
      kind: string;
      apiVersion: string;
      service: string;
      port: number;
    };
    replicas: { min: number; max: number };
    scaledownPeriod: number;
  };
};

// Deterministic name for the per-service ExternalName bridge. Distinct from
// the app's own ClusterIP Service (input.serviceSlug) so both co-exist in the
// namespace.
export function interceptorExternalNameSvcName(serviceSlug: string): string {
  return `${serviceSlug}-keda-interceptor`;
}

export function synthesizeInterceptorExternalName(
  input: ServiceManifestInput,
): V1Service | null {
  if (!scaleToZeroActive(input)) return null;
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: {
      name: interceptorExternalNameSvcName(input.serviceSlug),
      namespace: input.namespace,
      labels: serviceLabels(input),
    },
    spec: {
      type: "ExternalName",
      externalName: KEDA_INTERCEPTOR_PROXY_FQDN,
      ports: [
        {
          port: KEDA_INTERCEPTOR_PROXY_PORT,
          targetPort: KEDA_INTERCEPTOR_PROXY_PORT,
          protocol: "TCP",
        },
      ],
    },
  };
}

export function synthesizeHttpScaledObject(
  input: ServiceManifestInput,
): HttpScaledObject | null {
  if (!scaleToZeroActive(input)) return null;
  return {
    apiVersion: "http.keda.sh/v1alpha1",
    kind: "HTTPScaledObject",
    metadata: {
      name: input.serviceSlug,
      namespace: input.namespace,
      labels: serviceLabels(input),
    },
    spec: {
      hosts: [input.ingress.host],
      scaleTargetRef: {
        name: input.serviceSlug,
        kind: "Deployment",
        apiVersion: "apps/v1",
        service: input.serviceSlug,
        port: APP_SERVICE_PORT,
      },
      replicas: {
        min: SCALE_TO_ZERO_MIN_REPLICAS,
        max: SCALE_TO_ZERO_MAX_REPLICAS,
      },
      scaledownPeriod: SCALE_TO_ZERO_SCALEDOWN_PERIOD_SECONDS,
    },
  };
}

// Scale-to-zero only takes effect for a public service: the interceptor wakes
// the app on inbound HTTP through the Ingress, and only public services
// synthesize an Ingress. A scaleToZero row on a non-public scope is a no-op
// here (the service layer already rejects that combination on write).
export function scaleToZeroActive(input: ServiceManifestInput): boolean {
  return input.scaleToZero === true && input.ingress.enabled;
}
