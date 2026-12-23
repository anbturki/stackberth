import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { organization } from "./auth";
import { bytea } from "./column-types";

// Per-organization Data-Encryption-Key, wrapped by the platform KEK
// (env SECRETS_KEK_BASE64). Stored in its own table rather than as a
// column on `organization` so Better Auth's auth:generate cannot clobber
// it when the auth schema is regenerated.
//
// Lazily created on first secret write for the org. Unwrapped on demand
// inside the console process; never crosses the API boundary.
export const organizationSecretDek = pgTable("organization_secret_dek", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  dekWrapped: bytea("dek_wrapped").notNull(),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type OrganizationSecretDekRow =
  typeof organizationSecretDek.$inferSelect;
