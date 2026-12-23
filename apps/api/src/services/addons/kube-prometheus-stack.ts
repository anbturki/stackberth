import type { AddonInstaller } from "./types";

const CHART_VERSION = "87.0.0";
const RELEASE_NAME = "kube-prometheus-stack";
const NAMESPACE = "monitoring";

export const kubePrometheusStackInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: "https://prometheus-community.github.io/helm-charts",
  chartName: "kube-prometheus-stack",
  chartVersion: CHART_VERSION,
  // Metrics-only: Prometheus + node-exporter + kube-state-metrics (the data
  // source KRR right-sizing reads), with Grafana + Alertmanager disabled. The
  // platform has no dashboards/visualization; the metrics feed capacity
  // automation programmatically, not a UI. grafana.enabled/alertmanager.enabled
  // verified against the v87.0.0 chart values. Prometheus keeps the chart's
  // default retention; bump prometheus.prometheusSpec.retention via
  // valuesOverride if KRR's p95 window needs a longer history.
  defaultValues: {
    grafana: { enabled: false },
    alertmanager: { enabled: false },
  },
};
