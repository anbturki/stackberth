// Org-scoped read of the active workspace's resource plan (the ceiling the
// deploy path enforces), in tenant-facing product vocabulary. Resolves
// org -> tenant -> active host (1:1) -> the plan envelope. Deliberately returns
// ONLY the plan/limits, never the cluster id, namespace, provider, or any k8s
// noun. A tenant/agent reads this before
// deploying to know its headroom instead of hitting an over-quota rejection.

import type {
  OrgId,
  WorkspaceLimits,
} from "@aliturki/stackberth-common/schemas";
import { toWorkspaceLimits } from "@aliturki/stackberth-common/schemas";
import {
  hostClustersRepository,
  organizationsRepository,
} from "@aliturki/stackberth-db";
import { NotFoundError } from "../lib/errors";

export const workspaceLimitsService = {
  async get(orgId: OrgId): Promise<WorkspaceLimits> {
    const org = await organizationsRepository.getById(orgId);
    if (!org) throw new NotFoundError("Workspace");
    // No active host yet (still provisioning): plan is not resolvable, so the
    // consumer shows "being provisioned" rather than a stale ceiling.
    const cluster = await hostClustersRepository.getActiveByTenant(
      org.tenantId,
    );
    if (!cluster) return { plan: null, workspace: null, perApp: null };
    return toWorkspaceLimits(cluster.tier, cluster.resourceOverrides);
  },
};
