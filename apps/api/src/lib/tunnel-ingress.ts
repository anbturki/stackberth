import { APISERVER_REACH_MODE } from "@aliturki/stackberth-common/constants";
import type { cloudflare } from "@aliturki/stackberth-core/clients";
import type { HostClusterRow } from "@aliturki/stackberth-db";
import { apiserverTunnelHost } from "./apiserver-host";

// In-cluster origin the tunnel forwards every tenant-app hostname to: the
// bringup ingress controller. install.sh stage_traefik_install helm-installs
// release `traefik` in namespace `traefik` with a ClusterIP Service and
// websecure port 443, so `traefik.traefik.svc.cluster.local:443` is the service
// DNS (name/ns/port verified against install.sh chart 41.0.0 values). cloudflared
// preserves the original Host header, so a single catch-all rule lets Traefik
// route by host as usual. noTLSVerify because the service DNS name won't match
// the per-host LE cert Traefik serves.
const TUNNEL_ORIGIN_SERVICE = "https://traefik.traefik.svc.cluster.local:443";

// In-cluster origin for the API server, used only by apiserverReachMode
// cf-tunnel-access. kubernetes.default.svc is the API server's own Service in
// every cluster. noTLSVerify because the API server presents a cluster-CA cert
// that cloudflared has no bundle for; the hop is pod-to-Service inside the
// cluster network, and the console still authenticates with a bearer token that
// a passive observer on that hop could not forge.
const APISERVER_ORIGIN_SERVICE = "https://kubernetes.default.svc:443";

export type TunnelIngressInput = Pick<
  HostClusterRow,
  "id" | "apiserverReachMode"
>;

// The catch-all must stay last: cloudflared rejects a config whose final rule
// is hostname-scoped, so any hostname rule is prepended to it.
export function buildTunnelIngressConfig(
  row: TunnelIngressInput,
): cloudflare.CfdTunnelConfig {
  const catchAll: cloudflare.CfdTunnelIngressRule = {
    service: TUNNEL_ORIGIN_SERVICE,
    originRequest: { noTLSVerify: true },
  };
  if (row.apiserverReachMode !== APISERVER_REACH_MODE["cf-tunnel-access"]) {
    return { ingress: [catchAll] };
  }
  return {
    ingress: [
      {
        hostname: apiserverTunnelHost(row),
        service: APISERVER_ORIGIN_SERVICE,
        originRequest: { noTLSVerify: true },
      },
      catchAll,
    ],
  };
}
