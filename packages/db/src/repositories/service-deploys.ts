// Org-scoped repository for service_deploy rows.

import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "../client";
import { notifyPipelineUpdate } from "../notify";
import {
  type NewServiceDeployRow,
  type ServiceDeployRow,
  serviceDeploy,
} from "../schema/service-deploys";

export type CreateServiceDeployInput = Omit<
  NewServiceDeployRow,
  "id" | "createdAt"
>;

export const serviceDeploysRepository = {
  async create(input: CreateServiceDeployInput): Promise<ServiceDeployRow> {
    const db = getDb();
    const [row] = await db.insert(serviceDeploy).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  // Cross-org single-row read for the pipeline-events LISTEN handler.
  // The notify payload carries no org context; the SSE subscribe layer
  // gates org ownership via the serviceId.
  async findAnyById(id: string): Promise<ServiceDeployRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(serviceDeploy)
      .where(eq(serviceDeploy.id, id))
      .limit(1);
    return row ?? null;
  },

  async getById(id: string, orgId: OrgId): Promise<ServiceDeployRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(serviceDeploy)
      .where(
        and(eq(serviceDeploy.id, id), eq(serviceDeploy.organizationId, orgId)),
      )
      .limit(1);
    return row ?? null;
  },

  async listForService(
    serviceId: string,
    orgId: OrgId,
    limit = 20,
  ): Promise<ServiceDeployRow[]> {
    const db = getDb();
    return db
      .select()
      .from(serviceDeploy)
      .where(
        and(
          eq(serviceDeploy.serviceId, serviceId),
          eq(serviceDeploy.organizationId, orgId),
        ),
      )
      .orderBy(desc(serviceDeploy.createdAt))
      .limit(limit);
  },

  async latestForService(
    serviceId: string,
    orgId: OrgId,
  ): Promise<ServiceDeployRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(serviceDeploy)
      .where(
        and(
          eq(serviceDeploy.serviceId, serviceId),
          eq(serviceDeploy.organizationId, orgId),
        ),
      )
      .orderBy(desc(serviceDeploy.createdAt))
      .limit(1);
    return row ?? null;
  },

  // Cross-org variant for in-process event consumers (the deploy-status
  // informer) where the source event carries no org context. Same
  // pattern as findAnyById above: caller has already gated on a
  // cluster-internal signal, not user input.
  async findLatestForServiceAnyOrg(
    serviceId: string,
  ): Promise<ServiceDeployRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(serviceDeploy)
      .where(eq(serviceDeploy.serviceId, serviceId))
      .orderBy(desc(serviceDeploy.createdAt))
      .limit(1);
    return row ?? null;
  },

  async listByCluster(
    clusterId: string,
    orgId: OrgId,
  ): Promise<ServiceDeployRow[]> {
    const db = getDb();
    return db
      .select()
      .from(serviceDeploy)
      .where(
        and(
          eq(serviceDeploy.clusterId, clusterId),
          eq(serviceDeploy.organizationId, orgId),
        ),
      );
  },

  async updateStatus(
    id: string,
    orgId: OrgId,
    patch: Partial<
      Pick<ServiceDeployRow, "status" | "statusMessage" | "appliedRevision">
    >,
  ): Promise<ServiceDeployRow | null> {
    const db = getDb();
    const [row] = await db
      .update(serviceDeploy)
      .set(patch)
      .where(
        and(eq(serviceDeploy.id, id), eq(serviceDeploy.organizationId, orgId)),
      )
      .returning();
    if (row) {
      void notifyPipelineUpdate({
        kind: "service_deploy",
        id: row.id,
        serviceId: row.serviceId,
      });
    }
    return row ?? null;
  },

  async deleteById(id: string, orgId: OrgId): Promise<void> {
    const db = getDb();
    await db
      .delete(serviceDeploy)
      .where(
        and(eq(serviceDeploy.id, id), eq(serviceDeploy.organizationId, orgId)),
      );
  },

  // Mark every in-flight (pending/syncing) deploy for a service as superseded.
  // Called at the start of any new deploy (push webhook, manual, or MCP) so the
  // Deploys tab never keeps a stale/stuck rollout live once a newer one starts;
  // terminal rows (healthy/failed) are left as historical record. Returns the
  // affected rows so callers can log + emit GitHub Commit Status updates.
  async supersedeInFlightForService(
    serviceId: string,
  ): Promise<ServiceDeployRow[]> {
    const db = getDb();
    return db
      .update(serviceDeploy)
      .set({
        status: "superseded",
        statusMessage: "superseded by a newer deploy",
      })
      .where(
        and(
          eq(serviceDeploy.serviceId, serviceId),
          inArray(serviceDeploy.status, ["pending", "syncing"]),
        ),
      )
      .returning();
  },

  // Persists the GitHub Deployment id returned at create time so
  // subsequent status transitions can append DeploymentStatus rows.
  async setGithubDeploymentId(
    id: string,
    githubDeploymentId: string,
  ): Promise<void> {
    const db = getDb();
    await db
      .update(serviceDeploy)
      .set({ githubDeploymentId })
      .where(eq(serviceDeploy.id, id));
  },

  // workflow_run mapping: webhook handlers operate cross-org via the
  // installation -> service chain, so the status update can't take orgId.
  // Caller is responsible for having gated on serviceId via the webhook
  // payload's installation id.
  async updateStatusUnscoped(
    id: string,
    patch: Partial<
      Pick<ServiceDeployRow, "status" | "statusMessage" | "appliedRevision">
    >,
  ): Promise<ServiceDeployRow | null> {
    const db = getDb();
    const [row] = await db
      .update(serviceDeploy)
      .set(patch)
      .where(eq(serviceDeploy.id, id))
      .returning();
    if (row) {
      void notifyPipelineUpdate({
        kind: "service_deploy",
        id: row.id,
        serviceId: row.serviceId,
      });
    }
    return row ?? null;
  },

  // workflow_run mapping: find the most recent in-flight deploy for a
  // (service, commitSha). Used to attach the GHA run URL or flip to
  // failed when the build fails.
  async findInFlightByCommit(
    serviceId: string,
    commitSha: string,
  ): Promise<ServiceDeployRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(serviceDeploy)
      .where(
        and(
          eq(serviceDeploy.serviceId, serviceId),
          eq(serviceDeploy.commitSha, commitSha),
          inArray(serviceDeploy.status, ["pending", "syncing"]),
        ),
      )
      .limit(1);
    return row ?? null;
  },
};
