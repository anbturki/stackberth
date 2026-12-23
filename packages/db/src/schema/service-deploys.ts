import { createId } from "@paralleldrive/cuid2";
import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { cluster } from "./clusters";
import { environment } from "./environments";
import { service } from "./services";

// One row per service-in-a-cluster deploy. `kind` is "synthesized" - the
// console renders the K8s objects from data and SSAs them into the
// vCluster directly. `spec` carries the deploy receipt (image, hostname,
// namespace, manifest-input digest) for audit history.
export const serviceDeploy = pgTable(
  "service_deploy",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // Set only for vcluster-mode deploys (reserved adapter); null for
    // namespace-mode, where the host cluster is resolved via the org's tenant.
    clusterId: text("cluster_id").references(() => cluster.id, {
      onDelete: "cascade",
    }),
    slug: text("slug").notNull(),
    kind: text("kind").notNull(),
    spec: jsonb("spec").notNull(),
    status: text("status").notNull(),
    statusMessage: text("status_message"),
    appliedRevision: text("applied_revision"),
    // Deploys belong to a service. Nullable for backward-compat
    // with older rows; it can become NOT NULL once the wizard always
    // creates a service before triggering a deploy.
    serviceId: text("service_id").references(() => service.id, {
      onDelete: "cascade",
    }),
    environmentId: text("environment_id")
      .notNull()
      .references(() => environment.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha"),
    commitMessage: text("commit_message"),
    commitAuthorLogin: text("commit_author_login"),
    triggeredBy: text("triggered_by"),
    // Id of the GitHub Deployment object we created for this row.
    // Persisted so status transitions can append DeploymentStatus rows on
    // it without re-creating the deployment. Nullable when reporting was
    // skipped (no repo, no installation, or GitHub API failure).
    githubDeploymentId: text("github_deployment_id"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("service_deploy_org_idx").on(t.organizationId),
    index("service_deploy_cluster_idx").on(t.clusterId),
    index("service_deploy_service_idx").on(t.serviceId),
    index("service_deploy_environment_idx").on(t.environmentId),
    // No (cluster_id, slug) uniqueness: service_deploy rows are a
    // per-attempt audit log. One row is inserted per build success;
    // a unique on (cluster_id, slug) would block the second deploy onward.
    // The Argo Application (managed via SSA, named deterministically per
    // service) is the actual idempotent K8s-side object.
  ],
);

export type ServiceDeployRow = typeof serviceDeploy.$inferSelect;
export type NewServiceDeployRow = typeof serviceDeploy.$inferInsert;
