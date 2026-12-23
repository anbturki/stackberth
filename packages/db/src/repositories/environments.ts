// Environment repo. Project-scoped (not org-scoped) because the route layer
// always loads the parent project (org-gated) first, then asks for envs by
// projectId. v1 auto-creates "production" per project; non-prod envs are
// created on demand through environmentService.

import { and, asc, count, eq } from "drizzle-orm";
import { getDb } from "../client";
import { buildJob } from "../schema/build-jobs";
import {
  type EnvironmentInsert,
  type EnvironmentRow,
  environment,
} from "../schema/environments";
import { managedService } from "../schema/managed-services";
import { serviceDeploy } from "../schema/service-deploys";
import { serviceEnvVar } from "../schema/service-env-vars";
import { templateInstance } from "../schema/template-instances";

export type { EnvironmentRow };

export type CreateEnvironmentRow = Pick<
  EnvironmentInsert,
  "projectId" | "slug" | "displayName" | "isProduction"
>;

export const environmentsRepository = {
  async create(input: CreateEnvironmentRow): Promise<EnvironmentRow> {
    const db = getDb();
    const [row] = await db.insert(environment).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  async listByProject(projectId: string): Promise<EnvironmentRow[]> {
    const db = getDb();
    return db
      .select()
      .from(environment)
      .where(eq(environment.projectId, projectId))
      .orderBy(asc(environment.createdAt));
  },

  async getProductionForProject(
    projectId: string,
  ): Promise<EnvironmentRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(environment)
      .where(
        and(
          eq(environment.projectId, projectId),
          eq(environment.isProduction, true),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async getById(id: string): Promise<EnvironmentRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(environment)
      .where(eq(environment.id, id))
      .limit(1);
    return row ?? null;
  },

  async update(
    id: string,
    patch: Partial<
      Pick<EnvironmentInsert, "slug" | "displayName" | "sleepSchedule">
    >,
  ): Promise<EnvironmentRow | null> {
    if (
      patch.slug === undefined &&
      patch.displayName === undefined &&
      patch.sleepSchedule === undefined
    ) {
      return this.getById(id);
    }
    const db = getDb();
    const [row] = await db
      .update(environment)
      .set(patch)
      .where(eq(environment.id, id))
      .returning();
    return row ?? null;
  },

  async delete(id: string): Promise<void> {
    const db = getDb();
    await db.delete(environment).where(eq(environment.id, id));
  },

  // Counts rows that reference this environment via FK. Used by the
  // delete guard so we never silently cascade away a non-empty env.
  // All listed tables have `ON DELETE CASCADE` on environment_id, so a
  // raw delete would wipe their rows without the user knowing.
  async countDependents(envId: string): Promise<{
    envVars: number;
    deploys: number;
    builds: number;
    managedServices: number;
    templateInstances: number;
  }> {
    const db = getDb();
    const [[v], [d], [b], [m], [t]] = await Promise.all([
      db
        .select({ n: count() })
        .from(serviceEnvVar)
        .where(eq(serviceEnvVar.environmentId, envId)),
      db
        .select({ n: count() })
        .from(serviceDeploy)
        .where(eq(serviceDeploy.environmentId, envId)),
      db
        .select({ n: count() })
        .from(buildJob)
        .where(eq(buildJob.environmentId, envId)),
      db
        .select({ n: count() })
        .from(managedService)
        .where(eq(managedService.environmentId, envId)),
      db
        .select({ n: count() })
        .from(templateInstance)
        .where(eq(templateInstance.environmentId, envId)),
    ]);
    return {
      envVars: v?.n ?? 0,
      deploys: d?.n ?? 0,
      builds: b?.n ?? 0,
      managedServices: m?.n ?? 0,
      templateInstances: t?.n ?? 0,
    };
  },
};
