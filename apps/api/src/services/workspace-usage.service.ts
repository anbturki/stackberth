// Org-scoped assembly of the Usage page payload: resolves the org's active host,
// window, and measured usage (workspace-usage-resolve), then combines them with
// the plan-derived grants, the per-app breakdown, and any self-imposed spend caps
// into the tenant-facing WorkspaceUsage view. Product vocabulary only; never
// leaks the cluster id, namespace, or any k8s noun. Returns the null contract
// while the workspace is still provisioning (no active host), mirroring
// workspace-limits.service so the consumer shows "being provisioned".

import type {
  OrgId,
  WorkspaceUsage,
} from "@aliturki/stackberth-common/schemas";
import {
  assembleMeterViews,
  countMetersNearLimit,
} from "@aliturki/stackberth-common/schemas";
import { resolveEntitlement } from "./entitlement";
import { spendCapService } from "./spend-cap.service";
import { usageService } from "./usage.service";
import { resolveWorkspaceUsed } from "./workspace-usage-resolve";

const NOT_PROVISIONED: WorkspaceUsage = {
  plan: null,
  window: null,
  meters: [],
  byApp: [],
  nearLimitCount: 0,
  spendCaps: [],
};

export const workspaceUsageService = {
  async get(orgId: OrgId, now: Date = new Date()): Promise<WorkspaceUsage> {
    const resolved = await resolveWorkspaceUsed(orgId, now);
    if (!resolved) return NOT_PROVISIONED;
    const { cluster, bounds, asOf, used } = resolved;

    const grants = resolveEntitlement({ hostCluster: cluster });
    const [byApp, spendCaps] = await Promise.all([
      usageService.byApp(orgId, bounds, asOf),
      spendCapService.viewsFor(orgId, used),
    ]);
    const meters = assembleMeterViews(used, grants);

    return {
      plan: cluster.tier,
      window: {
        start: bounds.start.toISOString(),
        end: bounds.end.toISOString(),
        resetsAt: bounds.end.toISOString(),
      },
      meters,
      byApp,
      nearLimitCount: countMetersNearLimit(meters),
      spendCaps,
    };
  },
};
