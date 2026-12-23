import type { KubernetesObject } from "@kubernetes/client-node";

export const LONGHORN_API_VERSION = "longhorn.io/v1beta2";
export const LONGHORN_SYSTEM_NAMESPACE = "longhorn-system";

export type LonghornVolume = KubernetesObject & {
  apiVersion: typeof LONGHORN_API_VERSION;
  kind: "Volume";
  metadata: {
    name: string;
    namespace?: string;
    finalizers?: string[];
  };
  spec: { size: string };
  status?: {
    state?: string;
    robustness?: string;
    kubernetesStatus?: {
      namespace?: string;
      pvcName?: string;
      pvName?: string;
    };
    conditions?: Array<{
      type?: string;
      status?: string;
      reason?: string;
      message?: string;
      lastTransitionTime?: string;
      lastProbeTime?: string;
    }>;
  };
};
