import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../client";
import {
  type ProjectEnvVarInsert,
  type ProjectEnvVarRow,
  projectEnvVar,
} from "../schema/project-env-vars";
import { project } from "../schema/projects";

export type { ProjectEnvVarRow };

export type ProjectEnvVarUpsert = {
  key: string;
  valueCt: Buffer;
  isSecret: boolean;
  scope: ProjectEnvVarInsert["scope"];
};

async function assertOrgOwnsProject(
  projectId: string,
  orgId: OrgId,
): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.id, projectId), eq(project.organizationId, orgId)))
    .limit(1);
  if (!row) {
    throw new Error(
      `project ${projectId} not found for org ${orgId} (or not owned by it)`,
    );
  }
}

export const projectEnvVarsRepository = {
  async listForProject(
    projectId: string,
    orgId: OrgId,
  ): Promise<ProjectEnvVarRow[]> {
    await assertOrgOwnsProject(projectId, orgId);
    const db = getDb();
    return db
      .select()
      .from(projectEnvVar)
      .where(eq(projectEnvVar.projectId, projectId));
  },

  async applyBatch(input: {
    projectId: string;
    orgId: OrgId;
    upserts: ProjectEnvVarUpsert[];
    deletes: string[];
  }): Promise<void> {
    const { projectId, orgId, upserts, deletes } = input;
    await assertOrgOwnsProject(projectId, orgId);
    if (upserts.length === 0 && deletes.length === 0) return;

    const db = getDb();
    await db.transaction(async (tx) => {
      if (deletes.length > 0) {
        await tx
          .delete(projectEnvVar)
          .where(
            and(
              eq(projectEnvVar.projectId, projectId),
              inArray(projectEnvVar.key, deletes),
            ),
          );
      }
      for (const u of upserts) {
        const values: ProjectEnvVarInsert = {
          projectId,
          key: u.key,
          valueCt: u.valueCt,
          isSecret: u.isSecret,
          scope: u.scope,
          source: "user",
        };
        await tx
          .insert(projectEnvVar)
          .values(values)
          .onConflictDoUpdate({
            target: [projectEnvVar.projectId, projectEnvVar.key],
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
