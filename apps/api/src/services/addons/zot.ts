import { config } from "@aliturki/stackberth-common/config";
import { INGRESS_CLASS } from "@aliturki/stackberth-common/constants";
import { provisionTenantRegistry } from "../registry";
import type { AddonInstaller, AddonPreInstallSecret } from "./types";
import { ZOT_NAMESPACE, ZOT_SERVICE_PORT } from "./zot-service";

const CHART_REPO = "https://zotregistry.dev/helm-charts";
const CHART_NAME = "zot";
const CHART_VERSION = "0.1.118";
const RELEASE_NAME = "zot";
const NAMESPACE = ZOT_NAMESPACE;

const STORAGE_SECRET_NAME = "zot-storage-credentials";
const PUBKEY_SECRET_NAME = "zot-jwt-pubkey";
const PUBKEY_FILE = "jwt-public.pem";
// Disjoint from /etc/zot: subPath inside an RO parent fails at runc (EROFS).
const PUBKEY_MOUNT = "/etc/zot-auth";
const PUBKEY_CERT_PATH = `${PUBKEY_MOUNT}/${PUBKEY_FILE}`;

type RawOverride = {
  registryHost?: unknown;
  storageEndpoint?: unknown;
  storageBucket?: unknown;
  storageRegion?: unknown;
  storageRootDirectory?: unknown;
  storageAccessKeyId?: unknown;
  storageSecretAccessKey?: unknown;
  jwtAudience?: unknown;
  jwtPublicKeyPem?: unknown;
  ingressClassName?: unknown;
};

function asString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function resolve(override: unknown, label: string): string {
  const v = asString(override);
  if (!v) throw new Error(`zot addon requires ${label} from provision`);
  return v;
}

function zotConfigJson(input: {
  endpoint: string;
  bucket: string;
  region: string;
  rootDirectory: string;
  tokenRealm: string;
  audience: string;
}): string {
  return JSON.stringify(
    {
      distSpecVersion: "1.1.1",
      storage: {
        rootDirectory: "/var/lib/registry",
        // R2 has no DynamoDB equivalent, so zot rejects dedupe:true.
        dedupe: false,
        gc: true,
        gcDelay: "1h",
        gcInterval: "24h",
        retention: {
          policies: [
            {
              repositories: ["**/cache"],
              deleteUntagged: false,
              deleteReferrers: false,
            },
            {
              repositories: ["**"],
              deleteUntagged: true,
              deleteReferrers: true,
              keepTags: [
                {
                  patterns: [".*"],
                  mostRecentlyPushedCount: 10,
                  pulledWithin: "720h",
                },
              ],
            },
          ],
        },
        storageDriver: {
          name: "s3",
          rootdirectory: input.rootDirectory,
          region: input.region,
          regionendpoint: input.endpoint,
          bucket: input.bucket,
          secure: true,
          skipverify: false,
          forcepathstyle: true,
        },
      },
      http: {
        address: "0.0.0.0",
        port: String(ZOT_SERVICE_PORT),
        auth: {
          bearer: {
            // Points at the console, not this registry host: kubelet does the
            // OAuth2 realm dance, which only the console can answer.
            realm: input.tokenRealm,
            service: input.audience,
            cert: PUBKEY_CERT_PATH,
          },
        },
      },
      log: { level: "info" },
      extensions: {
        search: { enable: true },
        ui: { enable: true },
        metrics: { enable: true, prometheus: { path: "/metrics" } },
        scrub: { enable: true, interval: "24h" },
      },
    },
    null,
    2,
  );
}

export const zotInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: CHART_REPO,
  chartName: CHART_NAME,
  chartVersion: CHART_VERSION,
  secretKeys: [
    "storageAccessKeyId",
    "storageSecretAccessKey",
    "jwtPublicKeyPem",
  ],
  defaultValues: {},
  async provision(hostCluster) {
    const resolved = await provisionTenantRegistry(hostCluster);
    return {
      registryHost: resolved.registryHost,
      storageEndpoint: resolved.storage.endpoint,
      storageBucket: resolved.storage.bucket,
      storageRegion: resolved.storage.region,
      storageRootDirectory: resolved.storage.rootDirectory,
      storageAccessKeyId: resolved.storage.accessKeyId,
      storageSecretAccessKey: resolved.storage.secretAccessKey,
      jwtAudience: resolved.signer.audience,
      jwtPublicKeyPem: resolved.publicKeyPem,
    };
  },
  buildValues(rawOverride) {
    const o = rawOverride as RawOverride;
    const registryHost = resolve(o.registryHost, "registryHost");
    const endpoint = resolve(o.storageEndpoint, "storageEndpoint");
    const bucket = resolve(o.storageBucket, "storageBucket");
    const region = resolve(o.storageRegion, "storageRegion");
    const rootDirectory = resolve(
      o.storageRootDirectory,
      "storageRootDirectory",
    );
    const accessKeyId = resolve(o.storageAccessKeyId, "storageAccessKeyId");
    const secretAccessKey = resolve(
      o.storageSecretAccessKey,
      "storageSecretAccessKey",
    );
    const audience = resolve(o.jwtAudience, "jwtAudience");
    const publicKeyPem = resolve(o.jwtPublicKeyPem, "jwtPublicKeyPem");
    const ingressClassName =
      asString(o.ingressClassName) ?? INGRESS_CLASS.traefik;
    const publicOrigin = asString(config.STACKBERTH_PUBLIC_ORIGIN);
    if (!publicOrigin) {
      throw new Error(
        "zot addon requires STACKBERTH_PUBLIC_ORIGIN (the console public origin) for the registry token realm",
      );
    }
    const tokenRealm = `${publicOrigin.replace(/\/+$/, "")}/api/registry/token`;

    return {
      mountConfig: true,
      configFiles: {
        "config.json": zotConfigJson({
          endpoint,
          bucket,
          region,
          rootDirectory,
          tokenRealm,
          audience,
        }),
      },
      // S3 creds via env to keep them out of the ConfigMap-backed config.json.
      env: [
        {
          name: "AWS_ACCESS_KEY_ID",
          valueFrom: {
            secretKeyRef: {
              name: STORAGE_SECRET_NAME,
              key: "AWS_ACCESS_KEY_ID",
            },
          },
        },
        {
          name: "AWS_SECRET_ACCESS_KEY",
          valueFrom: {
            secretKeyRef: {
              name: STORAGE_SECRET_NAME,
              key: "AWS_SECRET_ACCESS_KEY",
            },
          },
        },
      ],
      externalSecrets: [
        { secretName: PUBKEY_SECRET_NAME, mountPath: PUBKEY_MOUNT },
      ],
      service: { type: "ClusterIP", port: ZOT_SERVICE_PORT },
      // registryHost is a single label under the cluster's app wildcard
      // (`registry-<cluster>.example.com`), so the wildcard default cert
      // covers it. No per-host cert: drop the tls block (the zot chart renders
      // `secretName` unconditionally, so a secret-less tls entry would emit an
      // empty secretName) and enable TLS via the Traefik router.tls annotation
      // so Traefik serves the wildcard default from the first push - no
      // one-time issuance window on install.
      ingress: {
        enabled: true,
        className: ingressClassName,
        pathtype: "Prefix",
        hosts: [{ host: registryHost, paths: [{ path: "/" }] }],
        tls: [],
        annotations: { "traefik.ingress.kubernetes.io/router.tls": "true" },
      },
      persistence: false,
      strategy: { type: "Recreate" },
      storageAccessKeyId: accessKeyId,
      storageSecretAccessKey: secretAccessKey,
      jwtPublicKeyPem: publicKeyPem,
    };
  },
  preInstallSecretsTemplate(values): AddonPreInstallSecret[] {
    const v = values as Record<string, unknown>;
    const accessKeyId = asString(v.storageAccessKeyId);
    const secretAccessKey = asString(v.storageSecretAccessKey);
    const publicKeyPem = asString(v.jwtPublicKeyPem);
    if (!accessKeyId || !secretAccessKey || !publicKeyPem) {
      throw new Error("zot addon storage credentials or public key missing");
    }
    return [
      {
        name: STORAGE_SECRET_NAME,
        namespace: NAMESPACE,
        stringData: {
          AWS_ACCESS_KEY_ID: accessKeyId,
          AWS_SECRET_ACCESS_KEY: secretAccessKey,
        },
      },
      {
        name: PUBKEY_SECRET_NAME,
        namespace: NAMESPACE,
        stringData: { [PUBKEY_FILE]: publicKeyPem },
      },
    ];
  },
};
