import { createPublicKey } from "node:crypto";
import { config } from "@aliturki/stackberth-common/config";
import {
  REGISTRY_MODE,
  TENANT_APP_ZONE_DEFAULT,
} from "@aliturki/stackberth-common/constants";
import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { k8s, registry } from "@aliturki/stackberth-core/clients";
import { synthesizeRegistryPullSecret } from "@aliturki/stackberth-core/manifest";
import {
  decryptPayload,
  type HostClusterRow,
  hostClustersRepository,
  organizationsRepository,
  tenantKeyringRepository,
} from "@aliturki/stackberth-db";
import { ConflictError, InternalError, NotFoundError } from "../../lib/errors";
import { ZOT_INTERNAL_ENDPOINT } from "../addons/zot-service";

const PULL_TOKEN_TTL_SECONDS = 24 * 60 * 60;

// Keep the registry host ONE label under the CF zone apex so the free Universal
// wildcard cert (first-level only) covers it: a bare-apex app zone gives
// `registry-<slug>.example.com`; a sub-zone app zone (e.g. dev.example.com)
// folds the sub-label in -> `registry-<slug>-dev.example.com` rather than the
// 2-level `registry-<slug>.dev.example.com`. Tunnel-reach clusters serve the
// registry proxied through the CF edge, so a deeper host would need paid certs.
export function deriveRegistryHost(clusterSlug: string): string {
  const zone = config.TENANT_APP_ZONE?.trim() || TENANT_APP_ZONE_DEFAULT;
  const [sub, ...apex] = zone.split(".");
  if (apex.length < 2) return `registry-${clusterSlug}.${zone}`;
  return `registry-${clusterSlug}-${sub}.${apex.join(".")}`;
}

// Keyed on the globally-unique cluster id, not the slug: slugs are unique only
// per-tenant (host_cluster_tenant_slug_uidx), so two tenants sharing a slug
// would collide in the one shared bucket.
export function deriveRegistryStoragePrefix(clusterId: string): string {
  return `/${clusterId}`;
}

export type RegistryStorage = {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  rootDirectory: string;
};

export type ResolvedRegistry = {
  registryHost: string;
  // In-cluster push/cache endpoint. Builds target this to bypass the CF edge
  // 100MB body cap; deploy pulls stay on the public registryHost. Same zot,
  // same repo, same storage - only the endpoint differs.
  internalRegistryHost: string;
  signer: registry.RegistrySigner;
  verifier: registry.RegistryVerifier;
  publicKeyPem: string;
  storage: RegistryStorage;
};

type StoredRegistryCreds = { accessKeyId: string; secretAccessKey: string };

async function resolveStorage(
  hostCluster: HostClusterRow,
): Promise<RegistryStorage> {
  // Dedicated per-cluster storage: owns the whole bucket, no prefix.
  if (
    hostCluster.registryStorageBucket &&
    hostCluster.registryStorageEndpoint &&
    hostCluster.registryStorageCredsEncryptedB64
  ) {
    const creds = JSON.parse(
      await decryptPayload(hostCluster.registryStorageCredsEncryptedB64),
    ) as StoredRegistryCreds;
    return {
      endpoint: hostCluster.registryStorageEndpoint,
      bucket: hostCluster.registryStorageBucket,
      region: config.REGISTRY_STORAGE_REGION,
      accessKeyId: creds.accessKeyId,
      secretAccessKey: creds.secretAccessKey,
      rootDirectory: "/",
    };
  }
  // Shared platform bucket; cluster slug is the storage prefix.
  const {
    REGISTRY_STORAGE_ENDPOINT: endpoint,
    REGISTRY_STORAGE_BUCKET: bucket,
    REGISTRY_STORAGE_ACCESS_KEY_ID: accessKeyId,
    REGISTRY_STORAGE_SECRET_ACCESS_KEY: secretAccessKey,
  } = config;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new InternalError(
      "Registry storage is not configured. Set the platform registry storage bucket + credentials.",
      "registry.storage_unset",
    );
  }
  return {
    endpoint,
    bucket,
    region: config.REGISTRY_STORAGE_REGION,
    accessKeyId,
    secretAccessKey,
    rootDirectory: deriveRegistryStoragePrefix(hostCluster.id),
  };
}

export async function resolveRegistry(
  hostCluster: HostClusterRow,
): Promise<ResolvedRegistry> {
  switch (hostCluster.registryMode) {
    case REGISTRY_MODE["zot-addon"]: {
      const keypair = await tenantKeyringRepository.registrySigningKeypair(
        hostCluster.tenantId,
      );
      const issuer = config.REGISTRY_JWT_ISSUER;
      const audience = config.REGISTRY_JWT_AUDIENCE;
      return {
        registryHost:
          hostCluster.registryHost ?? deriveRegistryHost(hostCluster.slug),
        internalRegistryHost: ZOT_INTERNAL_ENDPOINT,
        signer: { signingKey: keypair.privateKey, issuer, audience },
        verifier: {
          verifyingKey: createPublicKey(keypair.publicKeyPem),
          issuer,
          audience,
        },
        publicKeyPem: keypair.publicKeyPem,
        storage: await resolveStorage(hostCluster),
      };
    }
    case REGISTRY_MODE.byo:
      throw new ConflictError(
        "byo registry is a reserved mode not yet available",
        "registry.byo_unavailable",
      );
    default:
      throw new InternalError(
        `unknown registryMode ${hostCluster.registryMode}`,
        "registry.unknown_mode",
      );
  }
}

export async function resolveRegistryForOrg(
  orgId: OrgId,
): Promise<ResolvedRegistry> {
  const org = await organizationsRepository.getById(orgId);
  if (!org) throw new NotFoundError("Organization");
  const hostCluster = await hostClustersRepository.getActiveByTenant(
    org.tenantId,
  );
  if (!hostCluster) {
    throw new ConflictError(
      "No active host cluster for this tenant; bootstrap one before building",
      "host_cluster.none_active",
    );
  }
  return resolveRegistry(hostCluster);
}

export async function provisionTenantRegistry(
  hostCluster: HostClusterRow,
): Promise<ResolvedRegistry> {
  return resolveRegistry(hostCluster);
}

export async function ensurePullSecret(
  client: k8s.K8sClient,
  namespace: string,
  orgId: string,
  resolved: ResolvedRegistry,
): Promise<void> {
  const { token } = await registry.issueRegistryToken(
    {
      subject: `puller-${orgId}-${namespace}`,
      access: [{ type: "repository", name: `${orgId}/*`, actions: ["pull"] }],
      ttlSeconds: PULL_TOKEN_TTL_SECONDS,
    },
    resolved.signer,
  );
  const dockerConfigJson = registry.dockerConfigJsonForRegistry(
    resolved.registryHost,
    token,
  );
  await k8s.apply(
    client,
    synthesizeRegistryPullSecret({ namespace, dockerConfigJson }),
  );
}
