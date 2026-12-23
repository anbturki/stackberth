import type {
  BulkPasteServiceEnvVarsResult,
  ListServiceEnvVarsQuery,
  OrgId,
  PutServiceEnvVarsInput,
  ServiceEnvVar,
  ServiceEnvVarScope,
  UpsertServiceEnvVar,
} from "@aliturki/stackberth-common/schemas";
import { ENV_VAR_TOTAL_MAX_BYTES_PER_ENV } from "@aliturki/stackberth-common/schemas";
import {
  decryptValue,
  encryptValue,
  GCM_TAG_LEN_BYTES,
  NONCE_LEN_BYTES,
  type ServiceEnvVarRow,
  serviceEnvVarsRepository,
  servicesRepository,
  unwrapOrgDek,
  type ValueAad,
} from "@aliturki/stackberth-db";
import { enforceDedupe, validateUpserts } from "../lib/env-var-policy";
import { BadRequestError, NotFoundError } from "../lib/errors";
import { resolveEnvironmentForService } from "../lib/service-environment";
import { serviceService } from "./service.service";

async function resolveEnvIdForService(
  orgId: OrgId,
  serviceId: string,
  environmentId?: string,
): Promise<{ environmentId: string }> {
  const svc = await servicesRepository.getById(serviceId, orgId);
  if (!svc) throw new NotFoundError("Service");
  const env = await resolveEnvironmentForService(svc, environmentId);
  return { environmentId: env.id };
}

export const serviceEnvVarService = {
  async list(
    orgId: OrgId,
    serviceId: string,
    query: ListServiceEnvVarsQuery,
  ): Promise<ServiceEnvVar[]> {
    await serviceService.getById(orgId, serviceId);
    const { environmentId } = await resolveEnvIdForService(
      orgId,
      serviceId,
      query.environmentId,
    );
    const rows = await serviceEnvVarsRepository.listForService(
      serviceId,
      orgId,
      environmentId,
    );
    if (rows.length === 0) return [];

    const dek = query.reveal ? await unwrapOrgDek(orgId) : null;
    const out: ServiceEnvVar[] = [];
    for (const row of rows) {
      let value: string | null = null;
      if (query.reveal && dek) {
        value = await decryptValue(dek, row.valueCt, aadFor(orgId, row));
      } else if (!row.isSecret) {
        const dekHere = dek ?? (await unwrapOrgDek(orgId));
        value = await decryptValue(dekHere, row.valueCt, aadFor(orgId, row));
      }
      out.push(serialise(row, value));
    }

    if (query.reveal) {
      console.warn("[env-vars] reveal", {
        orgId,
        serviceId,
        environmentId,
        keys: rows.length,
      });
    }
    return out;
  },

  async applyBatch(
    orgId: OrgId,
    serviceId: string,
    input: PutServiceEnvVarsInput,
  ): Promise<{ applied: number; deleted: number }> {
    await serviceService.getById(orgId, serviceId);
    const { environmentId } = await resolveEnvIdForService(
      orgId,
      serviceId,
      input.environmentId,
    );

    validateUpserts(input.upserts);
    enforceDedupe(
      input.upserts.map((u) => u.key),
      input.deletes,
    );

    if (input.upserts.length === 0 && input.deletes.length === 0) {
      return { applied: 0, deleted: 0 };
    }

    await enforcePerEnvCap({
      orgId,
      serviceId,
      environmentId,
      upserts: input.upserts,
      deletes: input.deletes,
    });

    const dek = await unwrapOrgDek(orgId);
    const upserts = await Promise.all(
      input.upserts.map(async (u) => ({
        key: u.key,
        valueCt: await encryptValue(dek, u.value, {
          orgId,
          serviceId,
          environmentId,
          key: u.key,
        }),
        isSecret: u.isSecret,
        scope: u.scope,
        source: "user" as const,
      })),
    );

    await serviceEnvVarsRepository.applyBatch({
      serviceId,
      orgId,
      environmentId,
      upserts,
      deletes: input.deletes,
    });

    return { applied: input.upserts.length, deleted: input.deletes.length };
  },

  async bulkPaste(
    orgId: OrgId,
    serviceId: string,
    input: {
      text: string;
      isSecret: boolean;
      scope: ServiceEnvVarScope;
      environmentId?: string;
    },
  ): Promise<BulkPasteServiceEnvVarsResult> {
    await serviceService.getById(orgId, serviceId);
    const { environmentId } = await resolveEnvIdForService(
      orgId,
      serviceId,
      input.environmentId,
    );
    const parsed = parseDotEnv(input.text);
    if (parsed.size === 0) {
      return { added: [], updated: [], unchanged: [] };
    }

    const existing = await serviceEnvVarsRepository.listForService(
      serviceId,
      orgId,
      environmentId,
    );
    const dek = await unwrapOrgDek(orgId);
    const existingByKey = new Map<string, ServiceEnvVarRow>();
    for (const row of existing) existingByKey.set(row.key, row);

    const added: string[] = [];
    const updated: string[] = [];
    const unchanged: string[] = [];
    const upserts: UpsertServiceEnvVar[] = [];

    for (const [key, value] of parsed) {
      const prior = existingByKey.get(key);
      if (!prior) {
        added.push(key);
        upserts.push({
          key,
          value,
          isSecret: input.isSecret,
          scope: input.scope,
        });
        continue;
      }
      const priorValue = await decryptValue(
        dek,
        prior.valueCt,
        aadFor(orgId, prior),
      );
      if (priorValue === value) {
        unchanged.push(key);
        continue;
      }
      updated.push(key);
      upserts.push({
        key,
        value,
        isSecret: input.isSecret,
        scope: input.scope,
      });
    }

    if (upserts.length > 0) {
      await this.applyBatch(orgId, serviceId, {
        upserts,
        deletes: [],
        environmentId,
      });
    }
    return { added, updated, unchanged };
  },
};

function serialise(row: ServiceEnvVarRow, value: string | null): ServiceEnvVar {
  return {
    id: row.id,
    serviceId: row.serviceId,
    environmentId: row.environmentId,
    key: row.key,
    value,
    isSecret: row.isSecret,
    scope: row.scope as ServiceEnvVarScope,
    source: row.source as ServiceEnvVar["source"],
    updatedAt: row.updatedAt.toISOString(),
  };
}

function aadFor(orgId: OrgId, row: ServiceEnvVarRow): ValueAad {
  return {
    orgId,
    serviceId: row.serviceId,
    environmentId: row.environmentId,
    key: row.key,
  };
}

async function enforcePerEnvCap(input: {
  orgId: OrgId;
  serviceId: string;
  environmentId: string;
  upserts: UpsertServiceEnvVar[];
  deletes: string[];
}): Promise<void> {
  const current = await serviceEnvVarsRepository.listForService(
    input.serviceId,
    input.orgId,
    input.environmentId,
  );
  const upsertKeys = new Set(input.upserts.map((u) => u.key));
  const deleteKeys = new Set(input.deletes);
  let projected = 0;
  for (const row of current) {
    if (upsertKeys.has(row.key) || deleteKeys.has(row.key)) continue;
    projected += row.valueCt.byteLength;
  }
  for (const u of input.upserts) {
    projected +=
      Buffer.byteLength(u.value, "utf8") + NONCE_LEN_BYTES + GCM_TAG_LEN_BYTES;
  }
  if (projected > ENV_VAR_TOTAL_MAX_BYTES_PER_ENV) {
    throw new BadRequestError(
      `environment exceeds ${ENV_VAR_TOTAL_MAX_BYTES_PER_ENV} byte cap`,
      "env_vars.total_too_large",
    );
  }
}

export function parseDotEnv(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out.set(key, value);
  }
  return out;
}
