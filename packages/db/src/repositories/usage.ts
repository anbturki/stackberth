// Org-scoped usage-accounting reads. Returns raw reserved-allocation intervals
// (desired-state size + live interval per service); the meter adapter in the api
// layer turns them into compute/memory hours, applying the deploy-path defaults
// it single-sources so "allocated" matches what actually deployed. Kept out of
// the services repository - usage accounting is its own concern.

import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { LIVE_DEPLOY_STATUSES } from "@aliturki/stackberth-common/schemas";
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { getDb } from "../client";
import { buildJob } from "../schema/build-jobs";
import { serviceDeploy } from "../schema/service-deploys";
import { service } from "../schema/services";

// Half-open window [start, end) the rollup covers.
export type UsageWindowBounds = { start: Date; end: Date };

// One service's reserved-allocation interval. Desired-state fields are nullable
// exactly as stored (the adapter applies defaults). activeStart is the service's
// first live deploy; activeEnd is its soft-delete, or null while still active.
export type ServiceAllocationInterval = {
  serviceId: string;
  projectId: string;
  cpu: string | null;
  memory: string | null;
  replicas: number | null;
  activeStart: Date;
  activeEnd: Date | null;
};

export const usageRepository = {
  // Services live at any point in the window, with reserved size + active
  // interval. Only services whose first live deploy started before the window
  // ends and that were not deleted before it starts are returned; never-deployed
  // services reserve nothing and are excluded by the inner join.
  async allocationIntervals(
    orgId: OrgId,
    window: UsageWindowBounds,
  ): Promise<ServiceAllocationInterval[]> {
    const db = getDb();
    const firstLive = db
      .select({
        serviceId: serviceDeploy.serviceId,
        activeStart: sql<Date>`min(${serviceDeploy.createdAt})`.as(
          "active_start",
        ),
      })
      .from(serviceDeploy)
      .where(
        and(
          eq(serviceDeploy.organizationId, orgId),
          isNotNull(serviceDeploy.serviceId),
          inArray(serviceDeploy.status, [...LIVE_DEPLOY_STATUSES]),
        ),
      )
      .groupBy(serviceDeploy.serviceId)
      .as("first_live");

    const rows = await db
      .select({
        serviceId: service.id,
        projectId: service.projectId,
        cpu: service.cpu,
        memory: service.memory,
        replicas: service.replicas,
        activeStart: firstLive.activeStart,
        activeEnd: service.deletedAt,
      })
      .from(service)
      .innerJoin(firstLive, eq(firstLive.serviceId, service.id))
      .where(
        and(
          eq(service.organizationId, orgId),
          // firstLive.activeStart is a sql<Date> alias with no column type-
          // mapper, so a JS Date bound param reaches postgres-js unserialized and
          // throws. Compare against an ISO string (postgres coerces to
          // timestamptz); real `mode:"date"` columns below serialize fine.
          sql`${firstLive.activeStart} < ${window.end.toISOString()}`,
          or(isNull(service.deletedAt), gt(service.deletedAt, window.start)),
        ),
      );
    // Same alias caveat on the READ path: postgres-js returns an aggregate
    // timestamptz alias UNPARSED (a string), not a Date, despite sql<Date>. Coerce
    // so the reserved-usage clamp compares Date-to-Date instead of silently
    // failing (string > Date -> NaN -> false) and counting from the window start.
    return rows.map((r) => ({ ...r, activeStart: new Date(r.activeStart) }));
  },

  // Total build wall-clock seconds the org consumed in the window: sum of
  // (finished_at - started_at) over builds that COMPLETED inside it. A build is
  // attributed to the window it finished in; only builds with both timestamps
  // count (in-flight/never-started builds contribute nothing). Returned as raw
  // seconds; the caller maps to the meter's canonical unit.
  async buildSeconds(orgId: OrgId, window: UsageWindowBounds): Promise<number> {
    const db = getDb();
    const [row] = await db
      .select({
        seconds: sql<number>`coalesce(sum(extract(epoch from (${buildJob.finishedAt} - ${buildJob.startedAt}))), 0)`,
      })
      .from(buildJob)
      .where(
        and(
          eq(buildJob.organizationId, orgId),
          isNotNull(buildJob.startedAt),
          isNotNull(buildJob.finishedAt),
          gte(buildJob.finishedAt, window.start),
          lt(buildJob.finishedAt, window.end),
        ),
      );
    return Number(row?.seconds ?? 0);
  },
};
