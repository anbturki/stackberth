import type { AddonInstaller, AddonPreInstallSecret } from "./types";

const CHART_VERSION = "12.0.3";
const RELEASE_NAME = "velero";
const NAMESPACE = "velero";
const CREDENTIALS_SECRET_NAME = "velero-cloud-credentials";
const CREDENTIALS_SECRET_KEY = "cloud";
// Pinned plugin major; track Velero server compat per chart appVersion.
const PLUGIN_IMAGE = "velero/velero-plugin-for-aws:v1.13.0";

type RawOverride = {
  bucket?: unknown;
  region?: unknown;
  endpoint?: unknown;
  accessKeyId?: unknown;
  secretAccessKey?: unknown;
};

function asString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`velero addon requires valuesOverride.${label}`);
  }
  return value.trim();
}

function asOptionalString(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

export const veleroInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: "https://vmware-tanzu.github.io/helm-charts",
  chartName: "velero",
  chartVersion: CHART_VERSION,
  secretKeys: ["accessKeyId", "secretAccessKey"],
  defaultValues: {},
  buildValues(rawOverride) {
    const o = rawOverride as RawOverride;
    const bucket = asString(o.bucket, "bucket");
    const region = asString(o.region, "region");
    const endpoint = asOptionalString(o.endpoint);
    const accessKeyId = asString(o.accessKeyId, "accessKeyId");
    const secretAccessKey = asString(o.secretAccessKey, "secretAccessKey");
    const config: Record<string, unknown> = { region };
    if (endpoint) {
      config.s3Url = endpoint;
      config.s3ForcePathStyle = "true";
    }
    return {
      credentials: { existingSecret: CREDENTIALS_SECRET_NAME },
      initContainers: [
        {
          name: "velero-plugin-for-aws",
          image: PLUGIN_IMAGE,
          imagePullPolicy: "IfNotPresent",
          volumeMounts: [{ mountPath: "/target", name: "plugins" }],
        },
      ],
      configuration: {
        backupStorageLocation: [
          {
            name: "default",
            provider: "aws",
            bucket,
            default: true,
            config,
          },
        ],
        volumeSnapshotLocation: [
          { name: "default", provider: "aws", config: { region } },
        ],
      },
      bucket,
      region,
      ...(endpoint ? { endpoint } : {}),
      accessKeyId,
      secretAccessKey,
    };
  },
  preInstallSecretsTemplate(values): AddonPreInstallSecret[] {
    const accessKeyId = asString(
      (values as RawOverride).accessKeyId,
      "accessKeyId",
    );
    const secretAccessKey = asString(
      (values as RawOverride).secretAccessKey,
      "secretAccessKey",
    );
    const cloud = `[default]\naws_access_key_id=${accessKeyId}\naws_secret_access_key=${secretAccessKey}\n`;
    return [
      {
        name: CREDENTIALS_SECRET_NAME,
        namespace: NAMESPACE,
        stringData: { [CREDENTIALS_SECRET_KEY]: cloud },
      },
    ];
  },
};
