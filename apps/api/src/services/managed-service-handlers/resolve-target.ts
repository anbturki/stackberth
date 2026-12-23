import type { OrgId } from "@aliturki/stackberth-common/schemas";
import {
  environmentsRepository,
  type ManagedServiceRow,
  projectsRepository,
} from "@aliturki/stackberth-db";
import {
  type ResolvedDeployTarget,
  resolveDeployTarget,
} from "../deploy-target";

// Resolve the deploy target for a persisted managed-service row. Credential and
// cleanup paths hold only the row, so they re-resolve through the same port the
// create path used - one source of truth for "where does this service live".
export async function resolveRowDeployTarget(
  row: ManagedServiceRow,
): Promise<ResolvedDeployTarget | null> {
  const orgId = row.organizationId as OrgId;
  const project = await projectsRepository.getById(row.projectId, orgId);
  if (!project) return null;
  const env = row.environmentId
    ? await environmentsRepository.getById(row.environmentId)
    : null;
  return resolveDeployTarget({ orgId, project, env: env ?? undefined });
}
