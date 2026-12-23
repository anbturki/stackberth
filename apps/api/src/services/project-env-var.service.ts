import type {
  ListProjectEnvVarsQuery,
  OrgId,
  ProjectEnvVar,
  PutProjectEnvVarsInput,
  UpsertProjectEnvVar,
} from "@aliturki/stackberth-common/schemas";
import {
  ENV_VAR_TOTAL_MAX_BYTES_PER_ENV,
  SERVICE_ENV_VAR_SCOPE,
} from "@aliturki/stackberth-common/schemas";
import {
  decryptProjectVar,
  encryptProjectVar,
  GCM_TAG_LEN_BYTES,
  NONCE_LEN_BYTES,
  type ProjectEnvVarRow,
  type ProjectVarAad,
  projectEnvVarsRepository,
  unwrapOrgDek,
} from "@aliturki/stackberth-db";
import { enforceDedupe, validateUpserts } from "../lib/env-var-policy";
import { BadRequestError, NotFoundError } from "../lib/errors";
import { projectService } from "./project.service";
import { parseDotEnv } from "./service-env-var.service";

async function assertProject(orgId: OrgId, projectId: string): Promise<void> {
  const got = await projectService.getById(orgId, projectId).catch(() => null);
  if (!got) throw new NotFoundError("Project");
}

export const projectEnvVarService = {
  async list(
    orgId: OrgId,
    projectId: string,
    query: ListProjectEnvVarsQuery,
  ): Promise<ProjectEnvVar[]> {
    await assertProject(orgId, projectId);
    const rows = await projectEnvVarsRepository.listForProject(
      projectId,
      orgId,
    );
    if (rows.length === 0) return [];

    const dek = await unwrapOrgDek(orgId);
    const out: ProjectEnvVar[] = [];
    for (const row of rows) {
      let value: string | null = null;
      if (query.reveal || !row.isSecret) {
        value = await decryptProjectVar(dek, row.valueCt, aadFor(orgId, row));
      }
      out.push(serialise(row, value));
    }
    if (query.reveal) {
      console.warn("[project-env-vars] reveal", {
        orgId,
        projectId,
        keys: rows.length,
      });
    }
    return out;
  },

  async applyBatch(
    orgId: OrgId,
    projectId: string,
    input: PutProjectEnvVarsInput,
  ): Promise<{ applied: number; deleted: number }> {
    await assertProject(orgId, projectId);
    validateUpserts(input.upserts);
    enforceDedupe(
      input.upserts.map((u) => u.key),
      input.deletes,
    );
    if (input.upserts.length === 0 && input.deletes.length === 0) {
      return { applied: 0, deleted: 0 };
    }

    await enforcePerProjectCap({
      orgId,
      projectId,
      upserts: input.upserts,
      deletes: input.deletes,
    });

    const dek = await unwrapOrgDek(orgId);
    const upserts = await Promise.all(
      input.upserts.map(async (u) => ({
        key: u.key,
        valueCt: await encryptProjectVar(dek, u.value, {
          orgId,
          projectId,
          key: u.key,
        }),
        isSecret: u.isSecret,
        scope: u.scope,
      })),
    );
    await projectEnvVarsRepository.applyBatch({
      projectId,
      orgId,
      upserts,
      deletes: input.deletes,
    });
    return { applied: input.upserts.length, deleted: input.deletes.length };
  },

  async bulkPaste(
    orgId: OrgId,
    projectId: string,
    input: { text: string; isSecret: boolean },
  ): Promise<{ added: string[]; updated: string[]; unchanged: string[] }> {
    await assertProject(orgId, projectId);
    const parsed = parseDotEnv(input.text);
    if (parsed.size === 0) return { added: [], updated: [], unchanged: [] };

    const existing = await projectEnvVarsRepository.listForProject(
      projectId,
      orgId,
    );
    const dek = await unwrapOrgDek(orgId);
    const existingByKey = new Map<string, ProjectEnvVarRow>();
    for (const row of existing) existingByKey.set(row.key, row);

    const added: string[] = [];
    const updated: string[] = [];
    const unchanged: string[] = [];
    const upserts: UpsertProjectEnvVar[] = [];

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
      const priorValue = await decryptProjectVar(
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
      await this.applyBatch(orgId, projectId, { upserts, deletes: [] });
    }
    return { added, updated, unchanged };
  },

  // Returns every row's plaintext; caller filters by scope for the deploy merge.
  async listDecryptedForDeploy(
    orgId: OrgId,
    projectId: string,
  ): Promise<Array<{ key: string; value: string; scope: string }>> {
    const rows = await projectEnvVarsRepository.listForProject(
      projectId,
      orgId,
    );
    if (rows.length === 0) return [];
    const dek = await unwrapOrgDek(orgId);
    const out: Array<{ key: string; value: string; scope: string }> = [];
    for (const row of rows) {
      const value = await decryptProjectVar(
        dek,
        row.valueCt,
        aadFor(orgId, row),
      );
      out.push({ key: row.key, value, scope: row.scope });
    }
    return out;
  },
};

function serialise(row: ProjectEnvVarRow, value: string | null): ProjectEnvVar {
  return {
    id: row.id,
    projectId: row.projectId,
    key: row.key,
    value,
    isSecret: row.isSecret,
    scope: row.scope as ProjectEnvVar["scope"],
    source: row.source as ProjectEnvVar["source"],
    updatedAt: row.updatedAt.toISOString(),
  };
}

function aadFor(orgId: OrgId, row: ProjectEnvVarRow): ProjectVarAad {
  return { orgId, projectId: row.projectId, key: row.key };
}

async function enforcePerProjectCap(input: {
  orgId: OrgId;
  projectId: string;
  upserts: UpsertProjectEnvVar[];
  deletes: string[];
}): Promise<void> {
  const current = await projectEnvVarsRepository.listForProject(
    input.projectId,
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
      `project exceeds ${ENV_VAR_TOTAL_MAX_BYTES_PER_ENV} byte cap`,
      "env_vars.total_too_large",
    );
  }
}
