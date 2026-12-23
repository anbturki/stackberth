import {
  MANAGED_SERVICE_KIND,
  type ManagedServiceKind,
} from "@aliturki/stackberth-common/schemas";
import { Boxes, Database, HardDrive } from "lucide-react";

export type ResourceKindMeta = {
  kind: ManagedServiceKind;
  label: string;
  description: string;
  icon: typeof Database;
  // Per-kind identifier field label matching AWS / Railway conventions:
  // "DB instance identifier", "Cache identifier", "Bucket name".
  identifierLabel: string;
  identifierHint: string;
  slugPlaceholder: string;
  // Per-kind env-var key UX. envVarKeyLabel reads "Env var name" for
  // single-key kinds (DATABASE_URL, REDIS_URL) and "Env var prefix" for
  // Object Storage where the key prefixes 5 derived vars.
  envVarKeyLabel: string;
  envVarKeyDefault: string;
  injectedKeys: (envVarKey: string | null) => string[];
};

export const RESOURCE_KIND_META: Record<ManagedServiceKind, ResourceKindMeta> =
  {
    [MANAGED_SERVICE_KIND.POSTGRES]: {
      kind: MANAGED_SERVICE_KIND.POSTGRES,
      label: "Postgres",
      description:
        "Managed PostgreSQL via CloudNativePG. Injects DATABASE_URL.",
      icon: Database,
      identifierLabel: "Database identifier",
      identifierHint:
        "Lowercase letters, numbers, hyphens. Used in connection hostnames and the CNPG Cluster name.",
      slugPlaceholder: "main-db",
      envVarKeyLabel: "Env var name",
      envVarKeyDefault: "DATABASE_URL",
      injectedKeys: (envVarKey) => [envVarKey ?? "DATABASE_URL"],
    },
    [MANAGED_SERVICE_KIND.REDIS]: {
      kind: MANAGED_SERVICE_KIND.REDIS,
      label: "Redis",
      description:
        "Redis-compatible (Valkey). Injects REDIS_URL. Snapshots to object storage.",
      icon: Boxes,
      identifierLabel: "Cache identifier",
      identifierHint:
        "Lowercase letters, numbers, hyphens. Used in connection hostnames.",
      slugPlaceholder: "cache",
      envVarKeyLabel: "Env var name",
      envVarKeyDefault: "REDIS_URL",
      injectedKeys: (envVarKey) => [envVarKey ?? "REDIS_URL"],
    },
    [MANAGED_SERVICE_KIND.OBJECT_STORE]: {
      kind: MANAGED_SERVICE_KIND.OBJECT_STORE,
      label: "Object Storage",
      description:
        "S3-compatible bucket (Cloudflare R2). Injects S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION.",
      icon: HardDrive,
      identifierLabel: "Bucket name",
      identifierHint:
        "Lowercase letters, numbers, hyphens. Prefixed with 'stackberth-' on Cloudflare R2.",
      slugPlaceholder: "uploads",
      envVarKeyLabel: "Env var prefix",
      envVarKeyDefault: "S3",
      injectedKeys: (envVarKey) => {
        const prefix = envVarKey ?? "S3";
        return [
          `${prefix}_ENDPOINT`,
          `${prefix}_BUCKET`,
          `${prefix}_ACCESS_KEY_ID`,
          `${prefix}_SECRET_ACCESS_KEY`,
          `${prefix}_REGION`,
        ];
      },
    },
  };

export const RESOURCE_KIND_ORDER: ManagedServiceKind[] = [
  MANAGED_SERVICE_KIND.POSTGRES,
  MANAGED_SERVICE_KIND.REDIS,
  MANAGED_SERVICE_KIND.OBJECT_STORE,
];
