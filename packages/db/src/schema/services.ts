import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { project } from "./projects";

// The long-lived "service" identity: a piece of code that gets deployed
// repeatedly within a project. Distinct from `service_deploy`, which is a
// point-in-time deploy event (commit sha, image tag, status). A service
// has stable identity (slug, repo, builder config, port, custom domain)
// across deploys. The owning project carries the cluster placement.
//
// installationId is FK-shape to provider_credentials' encrypted
// github-app-installation payload (no DB constraint - the installation id
// lives inside encrypted credential JSON). When the install is revoked,
// the service row survives so history + UI labels stay intact.
//
// repoFullName is nullable so a service can be drafted before its repo is
// connected (wizard path).
export const service = pgTable(
  "service",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    kind: text("kind").notNull().default("web"),
    repoFullName: text("repo_full_name"),
    installationId: bigint("installation_id", { mode: "number" }),
    defaultBranch: text("default_branch").notNull().default("main"),
    // Build source: "git" (clone repoFullName) or "upload" (fetch the
    // tenant-uploaded archive at archiveKey). See SOURCE_KIND in @aliturki/stackberth-common.
    sourceKind: text("source_kind").notNull().default("git"),
    // Object-storage key of the uploaded source archive. Null for git sources.
    archiveKey: text("archive_key"),
    builder: text("builder").notNull().default("dockerfile"),
    dockerfilePath: text("dockerfile_path").notNull().default("Dockerfile"),
    buildContext: text("build_context").notNull().default("."),
    imageRef: text("image_ref"),
    port: integer("port").notNull().default(3000),
    customDomain: text("custom_domain"),
    // Cloudflare-for-SaaS custom-hostname id + status for the BYO custom domain.
    // Both null until the domain is provisioned. Ownership/DCV records are read
    // live from Cloudflare, not stored. See SERVICE_CUSTOM_DOMAIN_STATUS.
    customDomainCfHostnameId: text("custom_domain_cf_hostname_id"),
    customDomainStatus: text("custom_domain_status"),
    // Unified reachability. See NETWORK_SCOPES in @aliturki/stackberth-common.
    //   public    - Ingress synthesized at a tenant-zone hostname
    //   project   - ClusterIP only; same-namespace ingress (baseline)
    //   workspace - + reach NetworkPolicy allowing same-org namespaces
    networkScope: text("network_scope").notNull().default("public"),
    // How an env-var change on this service is reflected in the running
    // pod. See SERVICE_ENV_CHANGE_STRATEGY enum in @aliturki/stackberth-common.
    //   redeploy - same image, refreshed env values (fast)
    //   rebuild  - new build_job, build-scope vars baked in (slow)
    //   manual   - no-op; user clicks Deploy to apply
    envChangeStrategy: text("env_change_strategy")
      .notNull()
      .default("redeploy"),
    // Autoscaling enabled iff maxReplicas is set. Synth-layer defaults apply
    // when null. Availability during host drains (PDB) is platform-derived
    // from the replica count, not tenant-configured.
    replicas: integer("replicas"),
    cpu: text("cpu"),
    memory: text("memory"),
    healthCheckPath: text("health_check_path"),
    healthCheckInitialDelaySeconds: integer(
      "health_check_initial_delay_seconds",
    ),
    maxReplicas: integer("max_replicas"),
    autoscaleCpuPercent: integer("autoscale_cpu_percent"),
    // Scale-to-zero via the KEDA HTTP add-on. When true (public services
    // only), the deploy synth routes the Ingress through the KEDA interceptor
    // and emits an HTTPScaledObject with minReplicas 0. Mutually exclusive
    // with CPU autoscaling (maxReplicas): KEDA owns the Deployment's replica
    // count, so a second autoscaler would fight it.
    scaleToZero: boolean("scale_to_zero").notNull().default(false),
    // Spend-cap pause. Desired state, set only by the spend-cap
    // reconciler: true makes the deploy synth emit replicas 0 and suppress the
    // HPA/scale-to-zero so the workload stops and stays stopped (a tenant
    // redeploy re-reads this, so it can't accidentally un-pause past the cap).
    // Cleared when the cap breach clears (window reset / cap raised or removed).
    paused: boolean("paused").notNull().default(false),
    deletedAt: timestamp("deleted_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
  },
  (t) => [
    uniqueIndex("service_project_slug_uidx").on(t.projectId, t.slug),
    // One active claim on a BYO custom domain (reserve-before-provision).
    uniqueIndex("service_custom_domain_uidx")
      .on(t.customDomain)
      .where(sql`${t.deletedAt} IS NULL AND ${t.customDomain} IS NOT NULL`),
    // Push lookup: webhook arrives with (installation_id, repo, branch);
    // we need every service that matches.
    index("service_repo_lookup_idx").on(
      t.installationId,
      t.repoFullName,
      t.defaultBranch,
    ),
    index("service_project_idx").on(t.projectId),
    // Defense-in-depth bounds mirroring the zod refines in
    // @aliturki/stackberth-common/schemas/service.ts. Zod is the wire-side gate;
    // these CHECKs protect rows written through any future code path
    // that bypasses the service layer (e.g. direct migrations,
    // admin scripts).
    check(
      "service_replicas_bounds",
      sql`${t.replicas} IS NULL OR (${t.replicas} >= 1 AND ${t.replicas} <= 50)`,
    ),
    check(
      "service_max_replicas_bounds",
      sql`${t.maxReplicas} IS NULL OR (${t.maxReplicas} >= 2 AND ${t.maxReplicas} <= 50)`,
    ),
    check(
      "service_autoscale_cpu_percent_bounds",
      sql`${t.autoscaleCpuPercent} IS NULL OR (${t.autoscaleCpuPercent} >= 10 AND ${t.autoscaleCpuPercent} <= 90)`,
    ),
    check(
      "service_health_check_initial_delay_bounds",
      sql`${t.healthCheckInitialDelaySeconds} IS NULL OR (${t.healthCheckInitialDelaySeconds} >= 0 AND ${t.healthCheckInitialDelaySeconds} <= 300)`,
    ),
    // Regex format check lives in zod only (drizzle-kit's SQL serializer
    // can't handle the comma inside the regex char class).
    check(
      "service_health_check_path_bounds",
      sql`${t.healthCheckPath} IS NULL OR (length(${t.healthCheckPath}) <= 256 AND ${t.healthCheckPath} LIKE '/%')`,
    ),
    check(
      "service_cpu_format",
      sql`${t.cpu} IS NULL OR ${t.cpu} ~ '^[0-9]+m?$'`,
    ),
    check(
      "service_memory_format",
      sql`${t.memory} IS NULL OR ${t.memory} ~ '^[0-9]+(Mi|Gi)$'`,
    ),
    check(
      "service_network_scope_check",
      sql`${t.networkScope} IN ('public', 'project', 'workspace')`,
    ),
    // Scale-to-zero is only reachable through the public Ingress path (the
    // KEDA interceptor wakes the app on inbound HTTP), and it can't coexist
    // with the CPU HPA. Mirrors the zod refines + service-layer merged guard.
    check(
      "service_scale_to_zero_requires_public",
      sql`NOT ${t.scaleToZero} OR ${t.networkScope} = 'public'`,
    ),
    check(
      "service_scale_to_zero_excludes_hpa",
      sql`NOT ${t.scaleToZero} OR ${t.maxReplicas} IS NULL`,
    ),
  ],
);

export type ServiceRow = typeof service.$inferSelect;
export type ServiceInsert = typeof service.$inferInsert;
