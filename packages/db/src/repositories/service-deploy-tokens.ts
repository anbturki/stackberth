// Org-scoped repository for the per-service deploy tokens used by the
// tenant's GitHub Actions workflow build-callback. The raw token is never
// stored; only its sha256 hex hash. Verification is a single lookup on
// the unique tokenHash index plus a revokedAt IS NULL gate.

import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "../client";
import {
  type NewServiceDeployTokenRow,
  type ServiceDeployTokenRow,
  serviceDeployToken,
} from "../schema/service-deploy-tokens";

export type { ServiceDeployTokenRow };

export const serviceDeployTokensRepository = {
  async create(
    input: NewServiceDeployTokenRow,
  ): Promise<ServiceDeployTokenRow> {
    const db = getDb();
    const [row] = await db.insert(serviceDeployToken).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  // Verification path: cross-org by design. The caller passes the
  // serviceId from the URL; we filter by (tokenHash, serviceId) to avoid
  // cross-service token reuse. Returns null if no active row matches.
  async findActiveByHash(
    tokenHash: string,
    serviceId: string,
  ): Promise<ServiceDeployTokenRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(serviceDeployToken)
      .where(
        and(
          eq(serviceDeployToken.tokenHash, tokenHash),
          eq(serviceDeployToken.serviceId, serviceId),
          isNull(serviceDeployToken.revokedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async touchLastUsed(id: string): Promise<void> {
    const db = getDb();
    await db
      .update(serviceDeployToken)
      .set({ lastUsedAt: new Date() })
      .where(eq(serviceDeployToken.id, id));
  },

  // Revoke every active token for a service. Called before issuing a new
  // one so only one token is live per service at a time.
  async revokeAllActive(serviceId: string, orgId: OrgId): Promise<void> {
    const db = getDb();
    await db
      .update(serviceDeployToken)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(serviceDeployToken.serviceId, serviceId),
          eq(serviceDeployToken.organizationId, orgId),
          isNull(serviceDeployToken.revokedAt),
        ),
      );
  },
};
