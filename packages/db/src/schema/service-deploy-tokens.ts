import { createId } from "@paralleldrive/cuid2";
import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { service } from "./services";

// Per-service token used by the tenant's GitHub Actions workflow to
// authenticate to /api/services/:id/build-callback. The raw token is
// returned exactly once at creation time and stored hashed (sha256 hex);
// verification re-hashes and matches by the unique tokenHash index, so a
// DB leak does not expose live tokens.
//
// One ACTIVE token per service (revokedAt IS NULL). Re-issuing revokes
// the prior active row; history kept for audit until a service is
// archived (which cascades the rows away).
export const serviceDeployToken = pgTable(
  "service_deploy_token",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    serviceId: text("service_id")
      .notNull()
      .references(() => service.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { mode: "date", withTimezone: true }),
    revokedAt: timestamp("revoked_at", { mode: "date", withTimezone: true }),
  },
  (t) => [
    uniqueIndex("service_deploy_token_hash_uidx").on(t.tokenHash),
    index("service_deploy_token_service_idx").on(t.serviceId),
  ],
);

export type ServiceDeployTokenRow = typeof serviceDeployToken.$inferSelect;
export type NewServiceDeployTokenRow = typeof serviceDeployToken.$inferInsert;
