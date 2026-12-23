import { z } from "zod";
import { cpuQty, MANAGED_SERVICE_KIND, memQty, storageQty } from "./shared";

// PostGIS excluded: needs imageName swap to postgis-extension image (v2).
// bootstrap.initdb is one-shot in CloudNativePG;
// adding an extension post-create needs manual CREATE EXTENSION + restart.
export const POSTGRES_EXTENSIONS = [
  "pgvector",
  "pg_stat_statements",
  "pg_trgm",
  "uuid-ossp",
  "citext",
  "hstore",
] as const;
export const postgresExtensionSchema = z.enum(POSTGRES_EXTENSIONS);
export type PostgresExtension = z.infer<typeof postgresExtensionSchema>;

// Allowlisted postgresql.conf params. Operator-locked params (~60 listed
// in the CNPG postgresql_conf doc) are silently rejected if passed via
// spec.postgresql.parameters, so we restrict to ones safe to tune.
export const POSTGRES_TUNABLE_PARAMS = [
  "max_connections",
  "work_mem",
  "shared_buffers",
  "effective_cache_size",
  "maintenance_work_mem",
  "random_page_cost",
] as const;
export type PostgresTunableParam = (typeof POSTGRES_TUNABLE_PARAMS)[number];

export const postgresSpecSchema = z.object({
  kind: z.literal(MANAGED_SERVICE_KIND.POSTGRES),
  // CNPG image is pinned by major version; CNPG handles minor upgrades
  // in-place via primaryUpdateStrategy. Bounds track CNPG supported
  // releases (14-18 per cloudnative-pg.io supported_releases).
  postgresVersion: z.number().int().min(14).max(18).default(16),
  instances: z.number().int().min(1).max(3).default(1),
  storageSize: storageQty.default("10Gi"),
  // Optional separate WAL volume. Write-heavy workloads saturate IOPS
  // on the data volume; splitting WAL is a known fix.
  walStorageSize: storageQty.optional(),
  // initdb database name. Defaults to the managed-service slug with
  // hyphens normalized to underscores.
  databaseName: z
    .string()
    .min(1)
    .max(63)
    .regex(/^[a-z][a-z0-9_]*$/)
    .optional(),
  // Owner role name CNPG creates and grants ownership of `databaseName`.
  // Defaults to `databaseName`. CNPG requires username-in-secret to match
  // this value (cnpg docs Bootstrap > initdb > secret).
  username: z
    .string()
    .min(1)
    .max(63)
    .regex(/^[a-z][a-z0-9_]*$/)
    .optional(),
  // Owner role password. If omitted, the handler generates a 32-char
  // alphanumeric password and stores it in the credentials Secret. Stored
  // only inside the K8s Secret we create; never persisted in the
  // managed_service.spec column (zod strips on write via redaction in
  // the create-handler).
  password: z.string().min(8).max(128).optional(),
  // Pod-level resources. CPU is burstable (request only, optional limit);
  // memory request always equals the limit at synth because tenant
  // namespaces enforce maxLimitRequestRatio.memory=1 at admission.
  resources: z
    .object({
      requestsCpu: cpuQty.default("250m"),
      limitsCpu: cpuQty.optional(),
      limitsMemory: memQty.default("1Gi"),
    })
    .default({
      requestsCpu: "250m",
      limitsMemory: "1Gi",
    }),
  // Enabled extensions; bootstrap.initdb.postInitApplicationSQL emits
  // CREATE EXTENSION IF NOT EXISTS for each.
  extensions: z.array(postgresExtensionSchema).default(["pg_stat_statements"]),
  // Curated postgresql.conf knobs. Refine (not record-with-enum-key)
  // because zod v4 Record<EnumKey, V> requires every key present.
  parameters: z
    .record(z.string(), z.string().min(1).max(64))
    .default({})
    .refine(
      (v) =>
        Object.keys(v).every((k) =>
          (POSTGRES_TUNABLE_PARAMS as readonly string[]).includes(k),
        ),
      {
        message: `parameters keys must be one of: ${POSTGRES_TUNABLE_PARAMS.join(", ")}`,
      },
    ),
  // Backup retention. Schema carries it now; synthesizer wires it into
  // spec.backup.retentionPolicy once the platform R2 bucket + creds
  // plumbing lands.
  backupRetention: z.enum(["7d", "30d", "90d"]).default("30d"),
  // CNPG manages a separate superuser Secret when true. Most tenants
  // don't need this; enables CREATE EXTENSION for libs not in our
  // allowlist + other privileged ops.
  superuserAccess: z.boolean().default(false),
  // ISO timestamp of the most recent successful password rotation. Null
  // when the password has never been rotated since cluster creation.
  // Stored as string (not z.date()) because spec round-trips through
  // JSONB and the web bundle reads it as-is.
  lastRotatedAt: z.string().datetime().nullable().default(null),
});
export type PostgresSpec = z.infer<typeof postgresSpecSchema>;
