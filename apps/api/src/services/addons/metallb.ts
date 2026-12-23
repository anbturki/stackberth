import type { AddonExtraManifests, AddonInstaller } from "./types";

const CHART_VERSION = "0.16.1";
const RELEASE_NAME = "metallb";
const NAMESPACE = "metallb-system";

// Accepts an IPv4 range ("a.b.c.d-a.b.c.e") OR a CIDR ("a.b.c.d/nn"). MetalLB
// validates the actual addresses; we only screen out obvious nonsense.
const ADDRESS_PATTERN_RE =
  /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}(-\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}|\/\d{1,2})$/;

export const metallbInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: "https://metallb.github.io/metallb",
  chartName: "metallb",
  chartVersion: CHART_VERSION,
  defaultValues: {},
  extraManifestsTemplate(values): AddonExtraManifests {
    const range = values.addressRange;
    if (typeof range !== "string" || !ADDRESS_PATTERN_RE.test(range.trim())) {
      throw new Error(
        "metallb addon requires valuesOverride.addressRange (IPv4 range like '10.0.0.240-10.0.0.250' or CIDR like '10.0.0.0/24')",
      );
    }
    return {
      yaml: renderL2Config(range.trim()),
      // The validating webhook for IPAddressPool comes from the controller
      // Deployment; without this wait the apply races and dies with
      // "no endpoints available for service metallb-webhook-service".
      waitFor:
        "--for=condition=Available --timeout=180s " +
        "-n metallb-system deployment/metallb-controller",
    };
  },
};

function renderL2Config(range: string): string {
  return `---
apiVersion: metallb.io/v1beta1
kind: IPAddressPool
metadata:
  name: default
  namespace: ${NAMESPACE}
spec:
  addresses:
    - ${range}
---
apiVersion: metallb.io/v1beta1
kind: L2Advertisement
metadata:
  name: default
  namespace: ${NAMESPACE}
`;
}
