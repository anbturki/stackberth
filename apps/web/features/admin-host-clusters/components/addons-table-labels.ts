import {
  ADDON_STATE,
  type HostClusterAddonKind,
  type HostClusterAddonState,
} from "@aliturki/stackberth-common/constants";

export const KIND_LABEL: Record<HostClusterAddonKind, string> = {
  longhorn: "Longhorn",
  "cert-manager": "cert-manager",
  "external-dns": "external-dns",
  velero: "Velero",
  "kube-prometheus-stack": "kube-prometheus-stack",
  metallb: "MetalLB",
  "metrics-server": "metrics-server",
  zot: "Registry (zot)",
  "cloudnative-pg": "CloudNativePG",
  keda: "KEDA",
  "keda-http": "KEDA HTTP Add-on",
  "kube-green": "kube-green",
};

export const STATE_STYLE: Record<HostClusterAddonState, string> = {
  [ADDON_STATE.pending]: "bg-muted text-muted-foreground",
  [ADDON_STATE.installing]:
    "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  [ADDON_STATE.installed]: "bg-green-500/15 text-green-700 dark:text-green-300",
  [ADDON_STATE.uninstalling]:
    "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  [ADDON_STATE.failed]: "bg-red-500/15 text-red-700 dark:text-red-300",
};
