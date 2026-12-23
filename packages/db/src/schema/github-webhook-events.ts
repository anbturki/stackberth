import { createId } from "@paralleldrive/cuid2";
import {
  bigint,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// Append-only log of GitHub App webhook events. The receiver verifies the
// HMAC-SHA256 signature, inserts a row, then dispatches to in-process
// handlers. Replay-able: an operator can re-run handlers for a row by id.
//
// installationId is FK-shape only (no constraint): we want the event log
// to survive deletion of provider_credentials rows so we can audit "did
// this event arrive?" even after a tenant revokes the install.
//
// deliveryId is GitHub's X-GitHub-Delivery header - unique per delivery
// attempt. Used for idempotency: duplicate deliveries (GitHub redelivery)
// short-circuit at insert.
export const githubWebhookEvents = pgTable(
  "github_webhook_event",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    deliveryId: text("delivery_id").notNull(),
    eventType: text("event_type").notNull(),
    installationId: bigint("installation_id", { mode: "number" }),
    payload: jsonb("payload").notNull(),
    receivedAt: timestamp("received_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", {
      mode: "date",
      withTimezone: true,
    }),
    handlerErrors: jsonb("handler_errors"),
  },
  (t) => [
    uniqueIndex("github_webhook_event_delivery_uidx").on(t.deliveryId),
    index("github_webhook_event_type_received_idx").on(
      t.eventType,
      t.receivedAt,
    ),
    index("github_webhook_event_installation_idx").on(t.installationId),
  ],
);

export type GithubWebhookEventRow = typeof githubWebhookEvents.$inferSelect;
export type GithubWebhookEventInsert = typeof githubWebhookEvents.$inferInsert;
