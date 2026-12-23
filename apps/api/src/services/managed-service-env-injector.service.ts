import type {
  ManagedServiceKind,
  OrgId,
} from "@aliturki/stackberth-common/schemas";
import {
  encryptValue,
  type ManagedServiceRow,
  type ServiceRow,
  serviceEnvVarsRepository,
  servicesRepository,
  unwrapOrgDek,
} from "@aliturki/stackberth-db";
import { HANDLERS } from "./managed-service-handlers";

export function handlerFor(row: ManagedServiceRow) {
  return HANDLERS[row.kind as ManagedServiceKind];
}

export function resolveTargetServiceIds(
  row: ManagedServiceRow,
  projectServices: ServiceRow[],
): string[] {
  if (row.attachToAllServices) return projectServices.map((s) => s.id);
  const live = new Set(projectServices.map((s) => s.id));
  return row.attachServiceIds.filter((id) => live.has(id));
}

export async function applyManagedServiceEnvVars(
  row: ManagedServiceRow,
  targetServiceIds: string[],
): Promise<void> {
  if (targetServiceIds.length === 0) return;
  const handler = handlerFor(row);
  if (!handler) return;
  const vars = await handler.composeEnvVars(row);
  if (!vars || Object.keys(vars).length === 0) return;
  const entries: Array<[string, string]> = Object.entries(vars);

  const orgId = row.organizationId as OrgId;
  const dek = await unwrapOrgDek(orgId);
  for (const serviceId of targetServiceIds) {
    const upserts = await Promise.all(
      entries.map(async ([key, value]) => ({
        key,
        valueCt: await encryptValue(dek, value, {
          orgId,
          serviceId,
          environmentId: row.environmentId,
          key,
        }),
        isSecret: true,
        scope: "runtime" as const,
        source: "managed" as const,
      })),
    );
    await serviceEnvVarsRepository.applyBatch({
      serviceId,
      orgId,
      environmentId: row.environmentId,
      upserts,
      deletes: [],
    });
  }
}

export async function unapplyManagedServiceEnvVars(
  row: ManagedServiceRow,
  removedServiceIds: string[],
  keyOverride?: string | null,
): Promise<void> {
  if (removedServiceIds.length === 0) return;
  const handler = handlerFor(row);
  const keys = keyOverride ? [keyOverride] : (handler?.envVarKeys(row) ?? []);
  if (keys.length === 0) return;
  for (const serviceId of removedServiceIds) {
    await serviceEnvVarsRepository.applyBatch({
      serviceId,
      orgId: row.organizationId as OrgId,
      environmentId: row.environmentId,
      upserts: [],
      deletes: keys,
    });
  }
}

export async function listProjectServicesForInjection(
  projectId: string,
  orgId: OrgId,
): Promise<ServiceRow[]> {
  return servicesRepository.listByProject(projectId, orgId);
}
