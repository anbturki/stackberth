import { z } from "zod";

// Public (admin-only) wire shape for github_webhook_event rows.
// Dates serialized as ISO strings at the HTTP boundary.
export const githubWebhookEventSchema = z.object({
  id: z.string(),
  deliveryId: z.string(),
  eventType: z.string(),
  installationId: z.number().int().positive().nullable(),
  payload: z.unknown(),
  receivedAt: z.iso.datetime(),
  processedAt: z.iso.datetime().nullable(),
  handlerErrors: z.unknown().nullable(),
});
export type GithubWebhookEvent = z.infer<typeof githubWebhookEventSchema>;

// Per-handler error record persisted in handlerErrors (jsonb array).
export const githubHandlerErrorSchema = z.object({
  handler: z.string(),
  error: z.string(),
  timestamp: z.iso.datetime(),
});
export type GithubHandlerError = z.infer<typeof githubHandlerErrorSchema>;

// Admin list query.
export const listGithubEventsQuerySchema = z.object({
  type: z.string().optional(),
  installationId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(200).default(50),
});
export type ListGithubEventsQuery = z.infer<typeof listGithubEventsQuerySchema>;
