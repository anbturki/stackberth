import type { HostClusterAddonKind } from "@aliturki/stackberth-common/constants";
import { certManagerInstaller } from "./cert-manager";
import { cloudnativePgInstaller } from "./cloudnative-pg";
import { externalDnsInstaller } from "./external-dns";
import { kedaInstaller } from "./keda";
import { kedaHttpInstaller } from "./keda-http";
import { kubeGreenInstaller } from "./kube-green";
import { kubePrometheusStackInstaller } from "./kube-prometheus-stack";
import { longhornInstaller } from "./longhorn";
import { metallbInstaller } from "./metallb";
import { metricsServerInstaller } from "./metrics-server";
import type { AddonInstaller } from "./types";
import { veleroInstaller } from "./velero";
import { zotInstaller } from "./zot";

export type { AddonInstaller };

// Null entry: install UI shows "coming soon"; service throws addon_kind_unsupported.
export const ADDON_INSTALLERS: Record<
  HostClusterAddonKind,
  AddonInstaller | null
> = {
  longhorn: longhornInstaller,
  "cert-manager": certManagerInstaller,
  "external-dns": externalDnsInstaller,
  velero: veleroInstaller,
  "kube-prometheus-stack": kubePrometheusStackInstaller,
  metallb: metallbInstaller,
  "metrics-server": metricsServerInstaller,
  zot: zotInstaller,
  "cloudnative-pg": cloudnativePgInstaller,
  keda: kedaInstaller,
  "keda-http": kedaHttpInstaller,
  "kube-green": kubeGreenInstaller,
};

export const ADDON_SUPPORTED_KINDS: readonly HostClusterAddonKind[] =
  Object.entries(ADDON_INSTALLERS)
    .filter(([, v]) => v !== null)
    .map(([k]) => k as HostClusterAddonKind);

export type AddonCatalogEntry = {
  kind: HostClusterAddonKind;
  chartName: string;
  chartVersion: string;
  chartRepo: string;
  namespace: string;
};

export const ADDON_CATALOG: readonly AddonCatalogEntry[] = Object.entries(
  ADDON_INSTALLERS,
)
  .filter(
    (entry): entry is [HostClusterAddonKind, AddonInstaller] =>
      entry[1] !== null,
  )
  .map(([kind, inst]) => ({
    kind,
    chartName: inst.chartName,
    chartVersion: inst.chartVersion,
    chartRepo: inst.chartRepo,
    namespace: inst.namespace,
  }));
