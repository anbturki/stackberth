import type { AddonInstaller, AddonPreInstallSecret } from "./types";

const CHART_VERSION = "1.21.1";
const RELEASE_NAME = "external-dns";
const NAMESPACE = "external-dns";
const CLOUDFLARE_SECRET_NAME = "external-dns-cloudflare";
const CLOUDFLARE_SECRET_KEY = "apiKey";

export const externalDnsInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: "https://kubernetes-sigs.github.io/external-dns/",
  chartName: "external-dns",
  chartVersion: CHART_VERSION,
  secretKeys: ["apiToken"],
  defaultValues: {
    provider: { name: "cloudflare" },
    sources: ["ingress", "service"],
    policy: "sync",
    txtOwnerId: "external-dns",
    env: [
      {
        name: "CF_API_TOKEN",
        valueFrom: {
          secretKeyRef: {
            name: CLOUDFLARE_SECRET_NAME,
            key: CLOUDFLARE_SECRET_KEY,
          },
        },
      },
    ],
  },
  preInstallSecretsTemplate(values): AddonPreInstallSecret[] {
    const token = values.apiToken;
    if (typeof token !== "string" || token.trim().length === 0) {
      throw new Error(
        "external-dns addon requires valuesOverride.apiToken (Cloudflare API token with Zone:Read + DNS:Edit on the target zones)",
      );
    }
    return [
      {
        name: CLOUDFLARE_SECRET_NAME,
        namespace: NAMESPACE,
        stringData: { [CLOUDFLARE_SECRET_KEY]: token },
      },
    ];
  },
};
