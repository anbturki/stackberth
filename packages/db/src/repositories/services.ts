// Org-scoped service repository. Routes consume services via the
// service layer; nothing else touches db for these rows directly.
//
// Every read takes (id, orgId) per the org-scope gate convention - no
// unscoped helper for non-admin paths.

import { SERVICE_CUSTOM_DOMAIN_STATUS } from "@aliturki/stackberth-common/constants";
import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { and, count, desc, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { getDb } from "../client";
import { organization } from "../schema/auth";
import {
  type ServiceInsert,
  type ServiceRow,
  service,
} from "../schema/services";

export type { ServiceRow };

// `id` is caller-supplied (not left to the column default) because the slug
// embeds a fragment of it; see service.service.ts create.
// Scaling/health fields are REQUIRED here (present-but-nullable, via Required<>)
// so the create path must pass every one explicitly - dropping one is a compile
// error, not a silent null. Guards the regression where a sized create was
// accepted by the schema but never persisted.
export type CreateServiceRow = Pick<
  ServiceInsert,
  | "id"
  | "organizationId"
  | "projectId"
  | "slug"
  | "displayName"
  | "kind"
  | "repoFullName"
  | "installationId"
  | "defaultBranch"
  | "sourceKind"
  | "archiveKey"
  | "builder"
  | "dockerfilePath"
  | "buildContext"
  | "imageRef"
  | "port"
  | "networkScope"
  | "scaleToZero"
  | "createdBy"
> &
  Required<
    Pick<
      ServiceInsert,
      | "replicas"
      | "cpu"
      | "memory"
      | "maxReplicas"
      | "autoscaleCpuPercent"
      | "healthCheckPath"
      | "healthCheckInitialDelaySeconds"
    >
  >;

export type UpdateServicePatch = Partial<
  Pick<
    ServiceInsert,
    | "displayName"
    | "repoFullName"
    | "defaultBranch"
    | "builder"
    | "dockerfilePath"
    | "buildContext"
    | "port"
    | "customDomain"
    | "customDomainCfHostnameId"
    | "customDomainStatus"
    | "networkScope"
    | "scaleToZero"
  >
>;

// Narrow write for the capacity reconciler: only the two sizing fields it owns
// (CPU request + memory limit==request). Kept separate from UpdateServicePatch so
// the automated right-sizing path can never touch build/network/identity fields.
export type ServiceSizingPatch = Partial<Pick<ServiceInsert, "cpu" | "memory">>;

export const servicesRepository = {
  async create(input: CreateServiceRow): Promise<ServiceRow> {
    const db = getDb();
    const [row] = await db.insert(service).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  async getById(id: string, orgId: OrgId): Promise<ServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(service)
      .where(and(eq(service.id, id), eq(service.organizationId, orgId)))
      .limit(1);
    return row ?? null;
  },

  // Slug-based lookup: hits the (projectId, slug) unique index. Used by
  // the web route segments under /projects/<slug>/services/<slug> to
  // resolve the cuid2 id once per page load; sub-API calls then go to
  // /api/services/:id as usual.
  async getByProjectIdAndSlug(
    projectId: string,
    slug: string,
    orgId: OrgId,
  ): Promise<ServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(service)
      .where(
        and(
          eq(service.projectId, projectId),
          eq(service.slug, slug),
          eq(service.organizationId, orgId),
          isNull(service.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  // Cross-org single-row read for background listeners (service-env
  // notify, etc.). The notify payload carries no org context. Use only
  // from background listeners, never from a route.
  async findAnyById(id: string): Promise<ServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(service)
      .where(eq(service.id, id))
      .limit(1);
    return row ?? null;
  },

  async listByProject(
    projectId: string,
    orgId: OrgId,
    opts: { includeArchived?: boolean } = {},
  ): Promise<ServiceRow[]> {
    const db = getDb();
    const conds = [
      eq(service.projectId, projectId),
      eq(service.organizationId, orgId),
    ];
    if (!opts.includeArchived) conds.push(isNull(service.deletedAt));
    return db
      .select()
      .from(service)
      .where(and(...conds))
      .orderBy(desc(service.createdAt));
  },

  // Org-scoped list across every project. Powers the resource-centric Apps
  // list (service-per-row). Soft-deleted rows excluded unless requested.
  async listByOrg(
    orgId: OrgId,
    opts: { includeArchived?: boolean } = {},
  ): Promise<ServiceRow[]> {
    const db = getDb();
    const conds = [eq(service.organizationId, orgId)];
    if (!opts.includeArchived) conds.push(isNull(service.deletedAt));
    return db
      .select()
      .from(service)
      .where(and(...conds))
      .orderBy(desc(service.createdAt));
  },

  // Push-autodeploy lookup. Returns every service in any cluster that
  // is wired to this (installationId, repo, branch) tuple. Cross-org by
  // design: webhook arrives with installation context only, not org
  // context - the route layer filters/joins to org via the installation.
  async findByRepoForPush(
    installationId: number,
    repoFullName: string,
    branch: string,
  ): Promise<ServiceRow[]> {
    const db = getDb();
    return db
      .select()
      .from(service)
      .where(
        and(
          eq(service.installationId, installationId),
          eq(service.repoFullName, repoFullName),
          eq(service.defaultBranch, branch),
          isNull(service.deletedAt),
        ),
      );
  },

  async update(
    id: string,
    orgId: OrgId,
    patch: UpdateServicePatch,
  ): Promise<ServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(service)
      .set(patch)
      .where(and(eq(service.id, id), eq(service.organizationId, orgId)))
      .returning();
    return row ?? null;
  },

  async updateSizing(
    id: string,
    orgId: OrgId,
    patch: ServiceSizingPatch,
  ): Promise<ServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(service)
      .set(patch)
      .where(
        and(
          eq(service.id, id),
          eq(service.organizationId, orgId),
          isNull(service.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },

  async archive(id: string, orgId: OrgId): Promise<ServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(service)
      .set({ deletedAt: new Date() })
      .where(and(eq(service.id, id), eq(service.organizationId, orgId)))
      .returning();
    return row ?? null;
  },

  // Hard-delete. FK cascades on (build_job, service_deploy,
  // service_deploy_token).service_id remove dependent rows automatically;
  // cluster-side teardown (ArgoCD Application, in-flight K8s build Jobs)
  // is the caller's responsibility and must run BEFORE this call so a
  // failure there doesn't leave orphan k8s resources with no DB row to
  // attribute them to.
  async hardDelete(id: string, orgId: OrgId): Promise<ServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .delete(service)
      .where(and(eq(service.id, id), eq(service.organizationId, orgId)))
      .returning();
    return row ?? null;
  },

  // The build pipeline updates imageRef on a successful push. Stays
  // single-write to avoid the race of "deploy started, image not yet
  // assigned to the service row."
  async setImageRef(id: string, imageRef: string): Promise<void> {
    const db = getDb();
    await db.update(service).set({ imageRef }).where(eq(service.id, id));
  },

  // Spend-cap pause. Org-scoped and kept off the general patch: `paused` is
  // desired state managed only by the spend-cap reconciler, never a
  // tenant-editable field on the PUT path.
  async setPaused(
    id: string,
    orgId: OrgId,
    paused: boolean,
  ): Promise<ServiceRow | null> {
    const db = getDb();
    const [row] = await db
      .update(service)
      .set({ paused })
      .where(and(eq(service.id, id), eq(service.organizationId, orgId)))
      .returning();
    return row ?? null;
  },

  // Upload sources only: swap the stored archive for a freshly-uploaded one
  // before the next build reads it. Org-scoped, kept off the general patch
  // because archiveKey is never a tenant-editable field on the PUT path.
  async setArchiveKey(
    id: string,
    orgId: OrgId,
    archiveKey: string,
  ): Promise<void> {
    const db = getDb();
    await db
      .update(service)
      .set({ archiveKey })
      .where(and(eq(service.id, id), eq(service.organizationId, orgId)));
  },

  // Cross-org: every archiveKey any service row references, for the orphan-
  // archive GC sweep. Soft-deleted rows are intentionally included - the row
  // still owns its archive (hard-delete cascades the object cleanup), so its
  // key must never be swept while the row exists.
  async listAllArchiveKeys(): Promise<string[]> {
    const db = getDb();
    const rows = await db
      .selectDistinct({ archiveKey: service.archiveKey })
      .from(service)
      .where(isNotNull(service.archiveKey));
    return rows.map((r) => r.archiveKey).filter((k): k is string => k !== null);
  },

  // Count of live services with a BYO custom domain claimed across every
  // workspace in a tenant. Joins through organization.tenantId (services carry
  // only organizationId). Backs the per-tenant attach quota (validate-before-
  // create), so it runs before the edge provider is ever called.
  async countActiveCustomDomainsByTenant(tenantId: string): Promise<number> {
    const db = getDb();
    const [row] = await db
      .select({ n: count() })
      .from(service)
      .innerJoin(organization, eq(service.organizationId, organization.id))
      .where(
        and(
          eq(organization.tenantId, tenantId),
          isNull(service.deletedAt),
          isNotNull(service.customDomain),
        ),
      );
    return row?.n ?? 0;
  },

  // Cross-org: every live service whose BYO custom domain is registered
  // (customDomainCfHostnameId set) but not yet settled (status != active), for
  // the status reconciler's poll sweep. Background-only, like the archive GC.
  async listPendingCustomDomains(): Promise<ServiceRow[]> {
    const db = getDb();
    return db
      .select()
      .from(service)
      .where(
        and(
          isNull(service.deletedAt),
          isNotNull(service.customDomainCfHostnameId),
          isNotNull(service.customDomainStatus),
          ne(service.customDomainStatus, SERVICE_CUSTOM_DOMAIN_STATUS.ACTIVE),
        ),
      );
  },
};
