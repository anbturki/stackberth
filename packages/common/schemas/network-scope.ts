import { z } from "zod";

// Unified network reachability for any deployed resource (app service or
// managed service). Replaces the old service `expose` (public|internal) and
// managed `access` (public|private) knobs with one closed set.
//   public    - reachable from the internet (Ingress synthesized for apps,
//               LoadBalancer for managed services). Still password/TLS gated.
//   project   - reachable only from pods in the same project namespace
//               (ClusterIP, no Ingress). The deny-by-default baseline already
//               allows same-namespace ingress.
//   workspace - additionally reachable from any namespace in the same org
//               (workspace), via a reach NetworkPolicy selecting the workload
//               and allowing ingress from org-labeled namespaces. For the
//               legitimate case where an app and its database span projects.
export const NETWORK_SCOPES = {
  PUBLIC: "public",
  PROJECT: "project",
  WORKSPACE: "workspace",
} as const;
export const networkScopeSchema = z.enum([
  NETWORK_SCOPES.PUBLIC,
  NETWORK_SCOPES.PROJECT,
  NETWORK_SCOPES.WORKSPACE,
]);
export type NetworkScope = (typeof NETWORK_SCOPES)[keyof typeof NETWORK_SCOPES];
