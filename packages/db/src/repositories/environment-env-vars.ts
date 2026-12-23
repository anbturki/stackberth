import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../client";
import {
  type EnvironmentEnvVarInsert,
  type EnvironmentEnvVarRow,
  environmentEnvVar,
} from "../schema/environment-env-vars";
import { environment } from "../schema/environments";
import { project } from "../schema/projects";

export type { EnvironmentEnvVarRow };

export type EnvironmentEnvVarUpsert = {
  key: string;
  valueCt: Buffer;
  isSecret: boolean;
  scope: EnvironmentEnvVarInsert["scope"];
};

async function assertOrgOwnsEnvironment(
  environmentId: string,
  orgId: OrgId,
): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select({ id: environment.id })
    .from(environment)
    .innerJoin(project, eq(project.id, environment.projectId))
    .where(
      and(eq(environment.id, environmentId), eq(project.organizationId, orgId)),
    )
    .limit(1);
  if (!row) {
    throw new Error(
      `environment ${environmentId} not found for org ${orgId} (or not owned by it)`,
    );
  }
}

export const environmentEnvVarsRepository = {
  async listForEnvironment(
    environmentId: string,
    orgId: OrgId,
  ): Promise<EnvironmentEnvVarRow[]> {
    await assertOrgOwnsEnvironment(environmentId, orgId);
    const db = getDb();
    return db
      .select()
      .from(environmentEnvVar)
      .where(eq(environmentEnvVar.environmentId, environmentId));
  },

  async applyBatch(input: {
    environmentId: string;
    orgId: OrgId;
    upserts: EnvironmentEnvVarUpsert[];
    deletes: string[];
  }): Promise<void> {
    const { environmentId, orgId, upserts, deletes } = input;
    await assertOrgOwnsEnvironment(environmentId, orgId);
    if (upserts.length === 0 && deletes.length === 0) return;

    const db = getDb();
    await db.transaction(async (tx) => {
      if (deletes.length > 0) {
        await tx
          .delete(environmentEnvVar)
          .where(
            and(
              eq(environmentEnvVar.environmentId, environmentId),
              inArray(environmentEnvVar.key, deletes),
            ),
          );
      }
      for (const u of upserts) {
        const values: EnvironmentEnvVarInsert = {
          environmentId,
          key: u.key,
          valueCt: u.valueCt,
          isSecret: u.isSecret,
          scope: u.scope,
          source: "user",
        };
        await tx
          .insert(environmentEnvVar)
          .values(values)
          .onConflictDoUpdate({
            target: [environmentEnvVar.environmentId, environmentEnvVar.key],
            set: {
              valueCt: values.valueCt,
              isSecret: values.isSecret,
              scope: values.scope,
              updatedAt: new Date(),
            },
          });
      }
    });
  },
};
