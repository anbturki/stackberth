import { createId } from "@paralleldrive/cuid2";
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// Per-(org, provider account) record. Each org plugs in its own GitHub
// credential once at the org level; every app in the org reuses it.
//
// payloadEncryptedB64 stores the encrypted credential payload as base64.
// Cipher: AES-256-GCM with a single root key from env STACKBERTH_CREDENTIALS_ENC_KEY.
// IV is prepended to the ciphertext. See packages/db/src/crypto.ts.
export const providerCredentials = pgTable(
  "provider_credentials",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    orgId: text("org_id").notNull(),
    kind: text("kind").notNull(),
    label: text("label").notNull(),
    account: text("account").notNull(),
    authMethod: text("auth_method").notNull(),
    payloadEncryptedB64: text("payload_encrypted_b64").notNull(),
    status: text("status").notNull().default("unverified"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { mode: "date", withTimezone: true }),
  },
  (t) => [index("provider_credentials_org_idx").on(t.orgId)],
);
