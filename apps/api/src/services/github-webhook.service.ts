// Webhook receive + dispatch foundation. Handlers register
// into the registry. The receiver runs sync, in-request, so a handler must
// enqueue work and return fast (10s GitHub timeout).

import { config } from "@aliturki/stackberth-common/config";
import type { GithubHandlerError } from "@aliturki/stackberth-common/schemas";
import {
  type GithubWebhookEventRow,
  githubWebhookEventsRepository,
} from "@aliturki/stackberth-db";
import {
  BadRequestError,
  errorMessage,
  InternalError,
  NotFoundError,
} from "../lib/errors";
import { verifyGithubSignature } from "../lib/github-signature";

type GithubHandler = {
  // Event type to match - "push", "pull_request", "installation", ... or
  // "*" for any event (logging/audit handlers).
  eventType: string;
  // Stable name surfaced in error rows + logs.
  name: string;
  handle(event: GithubWebhookEventRow): Promise<void>;
};

const registry: GithubHandler[] = [];

export function registerGithubHandler(handler: GithubHandler): void {
  registry.push(handler);
}

function selectHandlers(eventType: string): GithubHandler[] {
  return registry.filter(
    (h) => h.eventType === eventType || h.eventType === "*",
  );
}

function extractInstallationId(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const installation = (payload as { installation?: { id?: unknown } })
    .installation;
  if (!installation || typeof installation !== "object") return null;
  const id = installation.id;
  return typeof id === "number" && Number.isFinite(id) ? id : null;
}

export const githubWebhookService = {
  // Receiver: HMAC verify -> idempotent insert -> dispatch -> markProcessed.
  // Returns the persisted row + whether it was a fresh insert (vs GitHub
  // redelivery). Throws BadRequestError on bad signature or missing headers.
  async receive(input: {
    rawBody: string;
    signature: string | null;
    deliveryId: string | null;
    eventType: string | null;
  }): Promise<{ row: GithubWebhookEventRow; duplicate: boolean }> {
    if (!config.GITHUB_APP_WEBHOOK_SECRET) {
      throw new InternalError(
        "GITHUB_APP_WEBHOOK_SECRET not configured; cannot verify webhooks",
      );
    }
    if (!input.deliveryId || !input.eventType) {
      throw new BadRequestError("missing X-GitHub-Delivery or X-GitHub-Event");
    }
    if (
      !verifyGithubSignature(
        input.rawBody,
        input.signature,
        config.GITHUB_APP_WEBHOOK_SECRET,
      )
    ) {
      throw new BadRequestError("invalid signature");
    }

    let payload: unknown;
    try {
      payload = JSON.parse(input.rawBody);
    } catch {
      throw new BadRequestError("body is not valid JSON");
    }

    const result = await githubWebhookEventsRepository.insert({
      deliveryId: input.deliveryId,
      eventType: input.eventType,
      installationId: extractInstallationId(payload),
      payload,
    });
    if (result.kind === "duplicate") {
      // Idempotent path: handlers ran on the original insert; don't fire
      // again on redelivery.
      return { row: result.row, duplicate: true };
    }
    await dispatchToHandlers(result.row);
    return { row: result.row, duplicate: false };
  },

  list(filter: { type?: string; installationId?: number; limit: number }) {
    return githubWebhookEventsRepository.list(filter);
  },

  async replay(id: string): Promise<GithubWebhookEventRow> {
    const row = await githubWebhookEventsRepository.getById(id);
    if (!row) throw new NotFoundError("Webhook event");
    await dispatchToHandlers(row);
    const refreshed = await githubWebhookEventsRepository.getById(id);
    return refreshed ?? row;
  },
};

async function dispatchToHandlers(row: GithubWebhookEventRow): Promise<void> {
  const handlers = selectHandlers(row.eventType);
  if (handlers.length === 0) {
    // Nothing to run, but record the dispatch attempt so the row carries
    // a processedAt timestamp once handlers exist + don't carry stale ones.
    await githubWebhookEventsRepository.markProcessed(row.id, null);
    return;
  }
  const errors: GithubHandlerError[] = [];
  for (const handler of handlers) {
    try {
      await handler.handle(row);
    } catch (err) {
      errors.push({
        handler: handler.name,
        error: errorMessage(err),
        timestamp: new Date().toISOString(),
      });
    }
  }
  await githubWebhookEventsRepository.markProcessed(
    row.id,
    errors.length > 0 ? errors : null,
  );
}
