import type {
  EnvironmentEnvVar,
  ListEnvironmentEnvVarsQuery,
  OrgId,
  PutEnvironmentEnvVarsInput,
  UpsertEnvironmentEnvVar,
} from "@aliturki/stackberth-common/schemas";
import {
  ENV_VAR_TOTAL_MAX_BYTES_PER_ENV,
  SERVICE_ENV_VAR_SCOPE,
} from "@aliturki/stackberth-common/schemas";
import {
  decryptEnvironmentVar,
  type EnvironmentEnvVarRow,
  type EnvironmentVarAad,
  encryptEnvironmentVar,
  environmentEnvVarsRepository,
  environmentsRepository,
  GCM_TAG_LEN_BYTES,
  NONCE_LEN_BYTES,
  projectsRepository,
  unwrapOrgDek,
} from "@aliturki/stackberth-db";
import { enforceDedupe, validateUpserts } from "../lib/env-var-policy";
import { BadRequestError, NotFoundError } from "../lib/errors";
import { parseDotEnv } from "./service-env-var.service";

// Verifies the env belongs to a project that this org owns. The
// repository's own assertOrgOwnsEnvironment does the same join, but we
// also need the env row for downstream calls.
async function loadEnvForOrg(orgId: OrgId, environmentId: string) {
  const env = await environmentsRepository.getById(environmentId);
  if (!env) throw new NotFoundError("Environment");
  const project = await projectsRepository.getById(env.projectId, orgId);
  if (!project) throw new NotFoundError("Environment");
  return env;
}

export const environmentEnvVarService = {
  async list(
    orgId: OrgId,
    environmentId: string,
    query: ListEnvironmentEnvVarsQuery,
  ): Promise<EnvironmentEnvVar[]> {
    await loadEnvForOrg(orgId, environmentId);
    const rows = await environmentEnvVarsRepository.listForEnvironment(
      environmentId,
      orgId,
    );
    if (rows.length === 0) return [];

    const dek = await unwrapOrgDek(orgId);
    const out: EnvironmentEnvVar[] = [];
    for (const row of rows) {
      let value: string | null = null;
      if (query.reveal || !row.isSecret) {
        value = await decryptEnvironmentVar(
          dek,
          row.valueCt,
          aadFor(orgId, row),
        );
      }
      out.push(serialise(row, value));
    }
    if (query.reveal) {
      console.warn("[env-env-vars] reveal", {
        orgId,
        environmentId,
        keys: rows.length,
      });
    }
    return out;
  },

  async applyBatch(
    orgId: OrgId,
    environmentId: string,
    input: PutEnvironmentEnvVarsInput,
  ): Promise<{ applied: number; deleted: number }> {
    await loadEnvForOrg(orgId, environmentId);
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
      environmentId,
      upserts: input.upserts,
      deletes: input.deletes,
    });

    const dek = await unwrapOrgDek(orgId);
    const upserts = await Promise.all(
      input.upserts.map(async (u) => ({
        key: u.key,
        valueCt: await encryptEnvironmentVar(dek, u.value, {
          orgId,
          environmentId,
          key: u.key,
        }),
        isSecret: u.isSecret,
        scope: u.scope,
      })),
    );
    await environmentEnvVarsRepository.applyBatch({
      environmentId,
      orgId,
      upserts,
      deletes: input.deletes,
    });
    return { applied: input.upserts.length, deleted: input.deletes.length };
  },

  async bulkPaste(
    orgId: OrgId,
    environmentId: string,
    input: { text: string; isSecret: boolean },
  ): Promise<{ added: string[]; updated: string[]; unchanged: string[] }> {
    await loadEnvForOrg(orgId, environmentId);
    const parsed = parseDotEnv(input.text);
    if (parsed.size === 0) return { added: [], updated: [], unchanged: [] };

    const existing = await environmentEnvVarsRepository.listForEnvironment(
      environmentId,
      orgId,
    );
    const dek = await unwrapOrgDek(orgId);
    const existingByKey = new Map<string, EnvironmentEnvVarRow>();
    for (const row of existing) existingByKey.set(row.key, row);

    const added: string[] = [];
    const updated: string[] = [];
    const unchanged: string[] = [];
    const upserts: UpsertEnvironmentEnvVar[] = [];

    for (const [key, value] of parsed) {
      const prior = existingByKey.get(key);
      if (!prior) {
        added.push(key);
        upserts.push({
          key,
          value,
          isSecret: input.isSecret,
          scope: SERVICE_ENV_VAR_SCOPE.RUNTIME,
        });
        continue;
      }
      const priorValue = await decryptEnvironmentVar(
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
        scope: SERVICE_ENV_VAR_SCOPE.RUNTIME,
      });
    }
    if (upserts.length > 0) {
      await this.applyBatch(orgId, environmentId, { upserts, deletes: [] });
    }
    return { added, updated, unchanged };
  },

  async listDecryptedForDeploy(
    orgId: OrgId,
    environmentId: string,
  ): Promise<Array<{ key: string; value: string; scope: string }>> {
    const rows = await environmentEnvVarsRepository.listForEnvironment(
      environmentId,
      orgId,
    );
    if (rows.length === 0) return [];
    const dek = await unwrapOrgDek(orgId);
    const out: Array<{ key: string; value: string; scope: string }> = [];
    for (const row of rows) {
      const value = await decryptEnvironmentVar(
        dek,
        row.valueCt,
        aadFor(orgId, row),
      );
      out.push({ key: row.key, value, scope: row.scope });
    }
    return out;
  },
};

function serialise(
  row: EnvironmentEnvVarRow,
  value: string | null,
): EnvironmentEnvVar {
  return {
    id: row.id,
    environmentId: row.environmentId,
    key: row.key,
    value,
    isSecret: row.isSecret,
    scope: row.scope as EnvironmentEnvVar["scope"],
    source: row.source as EnvironmentEnvVar["source"],
    updatedAt: row.updatedAt.toISOString(),
  };
}

function aadFor(orgId: OrgId, row: EnvironmentEnvVarRow): EnvironmentVarAad {
  return { orgId, environmentId: row.environmentId, key: row.key };
}

async function enforcePerEnvCap(input: {
  orgId: OrgId;
  environmentId: string;
  upserts: UpsertEnvironmentEnvVar[];
  deletes: string[];
}): Promise<void> {
  const current = await environmentEnvVarsRepository.listForEnvironment(
    input.environmentId,
    input.orgId,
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
