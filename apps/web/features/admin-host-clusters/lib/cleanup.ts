import type { CleanupStepKey } from "@aliturki/stackberth-common/schemas";

export const CLEANUP_STEP_LABELS: Record<CleanupStepKey, string> = {
  tailnetDevices: "Tailnet devices",
  operatorDevice: "Operator device",
  perClusterOAuthClient: "Cluster OAuth client",
  operatorOAuthClient: "Operator OAuth client",
  tagPolicy: "Tailnet tag policy",
  tunnel: "Tunnel",
  apiserverAccess: "API server Access",
  appDns: "App DNS",
  nodeRows: "Node records",
  hostRecord: "Host record",
};
