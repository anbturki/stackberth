import type { AddonInstaller } from "./types";

const CHART_VERSION = "3.13.1";
const RELEASE_NAME = "metrics-server";
const NAMESPACE = "metrics-server";

// The chart's Deployment uses `args` verbatim when set, so it REPLACES
// `defaultArgs` rather than appending. To add --kubelet-insecure-tls we must
// restate the four upstream defaults or metrics collection breaks (no
// metric-resolution / preferred-address-types). Verified against
// kubernetes-sigs/metrics-server charts/metrics-server/values.yaml.
//
// --kubelet-insecure-tls: K3s kubelets serve on a self-signed cert
// metrics-server can't verify, so without this the API returns no pod/node
// metrics. Standard K3s requirement.
export const metricsServerInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: "https://kubernetes-sigs.github.io/metrics-server/",
  chartName: "metrics-server",
  chartVersion: CHART_VERSION,
  defaultValues: {
    args: [
      "--cert-dir=/tmp",
      "--kubelet-preferred-address-types=InternalIP,ExternalIP,Hostname",
      "--kubelet-use-node-status-port",
      "--metric-resolution=15s",
      "--kubelet-insecure-tls",
    ],
  },
};
