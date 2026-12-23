// Append-only event log. Inserts are idempotent on deliveryId. Admin
// surfaces (list + replay) read from here.

import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "../client";
import {
  type GithubWebhookEventInsert,
  type GithubWebhookEventRow,
  githubWebhookEvents,
} from "../schema/github-webhook-events";

export type { GithubWebhookEventRow };

export type InsertGithubWebhookEventInput = Pick<
  GithubWebhookEventInsert,
  "deliveryId" | "eventType" | "installationId" | "payload"
>;

export type InsertResult =
  | { kind: "inserted"; row: GithubWebhookEventRow }
  | { kind: "duplicate"; row: GithubWebhookEventRow };

export const githubWebhookEventsRepository = {
  // ON CONFLICT DO NOTHING on deliveryId. Duplicate deliveries from GitHub
  // (redelivery, retries) return the original row without a re-insert.
  async insert(input: InsertGithubWebhookEventInput): Promise<InsertResult> {
    const db = getDb();
    const [inserted] = await db
      .insert(githubWebhookEvents)
      .values(input)
      .onConflictDoNothing({ target: githubWebhookEvents.deliveryId })
      .returning();
    if (inserted) return { kind: "inserted", row: inserted };
    const existing = await this.getByDeliveryId(input.deliveryId);
    if (!existing) throw new Error("insert lost the race for delivery id");
    return { kind: "duplicate", row: existing };
  },

  async getById(id: string): Promise<GithubWebhookEventRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(githubWebhookEvents)
      .where(eq(githubWebhookEvents.id, id))
      .limit(1);
    return row ?? null;
  },

  async getByDeliveryId(
    deliveryId: string,
  ): Promise<GithubWebhookEventRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(githubWebhookEvents)
      .where(eq(githubWebhookEvents.deliveryId, deliveryId))
      .limit(1);
    return row ?? null;
  },

  async list(filter: {
    type?: string;
    installationId?: number;
    limit: number;
  }): Promise<GithubWebhookEventRow[]> {
    const db = getDb();
    const conds = [] as ReturnType<typeof eq>[];
    if (filter.type) conds.push(eq(githubWebhookEvents.eventType, filter.type));
    if (filter.installationId !== undefined) {
      conds.push(eq(githubWebhookEvents.installationId, filter.installationId));
    }
    const where = conds.length > 0 ? and(...conds) : undefined;
    const query = db.select().from(githubWebhookEvents);
    const rows = await (where ? query.where(where) : query)
      .orderBy(desc(githubWebhookEvents.receivedAt))
      .limit(filter.limit);
    return rows;
  },

  // Record handler outcomes. `processedAt` is set on first successful
  // dispatch round; later replays bump it. `handlerErrors` is replaced (not
  // appended) so the row reflects the latest dispatch only - reach into
  // logs for historical failures.
  async markProcessed(
    id: string,
    handlerErrors: unknown[] | null,
  ): Promise<void> {
    const db = getDb();
    await db
      .update(githubWebhookEvents)
      .set({
        processedAt: sql`now()`,
        handlerErrors:
          handlerErrors && handlerErrors.length > 0 ? handlerErrors : null,
      })
      .where(eq(githubWebhookEvents.id, id));
  },
};
