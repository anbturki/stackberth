import type { AddonInstaller } from "./types";

// Requires open-iscsi + nfs-common + iscsi_tcp on each host node; not bundled,
// so without them pods CrashLoopBackOff with "iscsiadm not found".
export const longhornInstaller: AddonInstaller = {
  releaseName: "longhorn",
  releaseLabel: "app.kubernetes.io/instance=longhorn",
  namespace: "longhorn-system",
  chartRepo: "https://charts.longhorn.io",
  chartName: "longhorn",
  chartVersion: "1.12.0",
  defaultValues: {
    persistence: {
      defaultClass: false,
      defaultClassReplicaCount: 1,
    },
    defaultSettings: { defaultReplicaCount: 1 },
  },
};
