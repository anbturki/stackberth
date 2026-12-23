import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { bytea } from "./column-types";
import { tenant } from "./tenants";

// Per-tenant root key, wrapped by the platform KEK (env SECRETS_KEK_BASE64).
// Generated at tenant creation. Purpose subkeys are HKDF-derived from the
// unwrapped root on demand (never stored): registry-signing today, room for
// more later. Unwrapped only inside the console process; never crosses the
// API boundary.
export const tenantKeyring = pgTable("tenant_keyring", {
  tenantId: text("tenant_id")
    .primaryKey()
    .references(() => tenant.id, { onDelete: "cascade" }),
  rootKeyWrapped: bytea("root_key_wrapped").notNull(),
  // Rotation handle for the registry-signing subkey: bumping it changes the
  // HKDF info, yielding a fresh keypair without touching the root.
  registrySigningVersion: integer("registry_signing_version")
    .notNull()
    .default(1),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type TenantKeyringRow = typeof tenantKeyring.$inferSelect;
