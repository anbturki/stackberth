import { config } from "@aliturki/stackberth-common/config";
import {
  CLUSTER_ISSUERS,
  type ClusterIssuer,
} from "@aliturki/stackberth-common/constants";

// The cert-manager addon installs the DNS-01 issuers only when a CF token is
// wired (see coreAddonValues); without it only the HTTP-01 pair exists. Pick the
// issuer that is actually installed so an Ingress never references a missing one.
export function defaultClusterIssuer(): ClusterIssuer {
  return config.CLOUDFLARE_API_TOKEN
    ? CLUSTER_ISSUERS.dnsProd
    : CLUSTER_ISSUERS.httpProd;
}
