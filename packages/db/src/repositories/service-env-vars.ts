// Service env-var rows. Always scoped to (serviceId, orgId) via a join
// to the parent service - callers must already have org-scoped the
// service before consuming these helpers, but defence-in-depth is cheap.
//
// Plaintext values are encrypted/decrypted at the service layer (which
// owns AAD construction + DEK unwrapping). This repo deals only in
// ciphertext bytea.

import type {
  OrgId,
  ServiceEnvVarSource,
} from "@aliturki/stackberth-common/schemas";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../client";
import {
  SERVICE_ENV_NOTIFY_CHANNEL,
  type ServiceEnvVarInsert,
  type ServiceEnvVarRow,
  type ServiceEnvVarScope,
  serviceEnvVar,
} from "../schema/service-env-vars";
import { service } from "../schema/services";

export type { ServiceEnvVarRow, ServiceEnvVarScope };

export type ServiceEnvVarUpsert = {
  key: string;
  valueCt: Buffer;
  isSecret: boolean;
  scope: ServiceEnvVarScope;
  source?: ServiceEnvVarSource;
  sourceLinkId?: string | null;
};

async function assertOrgOwnsService(
  serviceId: string,
  orgId: OrgId,
): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select({ id: service.id })
    .from(service)
    .where(and(eq(service.id, serviceId), eq(service.organizationId, orgId)))
    .limit(1);
  if (!row) {
    throw new Error(
      `service ${serviceId} not found for org ${orgId} (or not owned by it)`,
    );
  }
}

export const serviceEnvVarsRepository = {
  async listForService(
    serviceId: string,
    orgId: OrgId,
    environmentId: string,
  ): Promise<ServiceEnvVarRow[]> {
    await assertOrgOwnsService(serviceId, orgId);
    const db = getDb();
    return db
      .select()
      .from(serviceEnvVar)
      .where(
        and(
          eq(serviceEnvVar.serviceId, serviceId),
          eq(serviceEnvVar.environmentId, environmentId),
        ),
      );
  },

  // Atomic batch: upserts + deletes for one (service, environment) in a single
  // transaction. Other keys in the same environment are untouched.
  async applyBatch(input: {
    serviceId: string;
    orgId: OrgId;
    environmentId: string;
    upserts: ServiceEnvVarUpsert[];
    deletes: string[];
  }): Promise<void> {
    const { serviceId, orgId, environmentId, upserts, deletes } = input;
    await assertOrgOwnsService(serviceId, orgId);
    if (upserts.length === 0 && deletes.length === 0) return;

    const db = getDb();
    await db.transaction(async (tx) => {
      if (deletes.length > 0) {
        await tx
          .delete(serviceEnvVar)
          .where(
            and(
              eq(serviceEnvVar.serviceId, serviceId),
              eq(serviceEnvVar.environmentId, environmentId),
              inArray(serviceEnvVar.key, deletes),
            ),
          );
      }
      for (const u of upserts) {
        const values: ServiceEnvVarInsert = {
          serviceId,
          environmentId,
          key: u.key,
          valueCt: u.valueCt,
          isSecret: u.isSecret,
          scope: u.scope,
          source: u.source ?? "user",
          sourceLinkId: u.sourceLinkId ?? null,
        };
        await tx
          .insert(serviceEnvVar)
          .values(values)
          .onConflictDoUpdate({
            target: [
              serviceEnvVar.serviceId,
              serviceEnvVar.environmentId,
              serviceEnvVar.key,
            ],
            set: {
              valueCt: values.valueCt,
              isSecret: values.isSecret,
              scope: values.scope,
              source: values.source,
              sourceLinkId: values.sourceLinkId,
              updatedAt: new Date(),
            },
          });
      }
    });

    await notifyServiceEnvChanged(serviceId);
  },

  async listBySourceLink(input: {
    serviceId: string;
    environmentId: string;
    sourceLinkId: string;
  }): Promise<ServiceEnvVarRow[]> {
    const db = getDb();
    return db
      .select()
      .from(serviceEnvVar)
      .where(
        and(
          eq(serviceEnvVar.serviceId, input.serviceId),
          eq(serviceEnvVar.environmentId, input.environmentId),
          eq(serviceEnvVar.sourceLinkId, input.sourceLinkId),
        ),
      );
  },

  async deleteAllBySourceLink(input: {
    serviceId: string;
    environmentId: string;
    sourceLinkId: string;
  }): Promise<number> {
    const db = getDb();
    const rows = await db
      .delete(serviceEnvVar)
      .where(
        and(
          eq(serviceEnvVar.serviceId, input.serviceId),
          eq(serviceEnvVar.environmentId, input.environmentId),
          eq(serviceEnvVar.sourceLinkId, input.sourceLinkId),
        ),
      )
      .returning({ id: serviceEnvVar.id });
    if (rows.length > 0) await notifyServiceEnvChanged(input.serviceId);
    return rows.length;
  },

  async listAllBySourceLink(sourceLinkId: string): Promise<ServiceEnvVarRow[]> {
    const db = getDb();
    return db
      .select()
      .from(serviceEnvVar)
      .where(eq(serviceEnvVar.sourceLinkId, sourceLinkId));
  },
};

// Fire-and-forget: errors are logged but do not block the calling
// transaction. The DB write already succeeded; the reconciler's 30s
// poll loop picks up missed notifies on the next tick.
export async function notifyServiceEnvChanged(
  serviceId: string,
): Promise<void> {
  try {
    await getDb().execute(
      sql`SELECT pg_notify(${SERVICE_ENV_NOTIFY_CHANNEL}, ${serviceId})`,
    );
  } catch (err) {
    console.warn(
      "[notify] service-env notify failed",
      err instanceof Error ? err.message : err,
    );
  }
}
