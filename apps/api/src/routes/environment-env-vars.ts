import {
  bulkPasteEnvironmentEnvVarsInputSchema,
  listEnvironmentEnvVarsQuerySchema,
  putEnvironmentEnvVarsInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import * as z from "zod";
import { authPlugin } from "../plugins/auth.plugin";
import { environmentEnvVarService } from "../services/environment-env-var.service";

export const environmentEnvVarsRoute = new Elysia({
  prefix: "/api/environments",
  tags: ["environment-env-vars"],
})
  .use(authPlugin)
  .get(
    "/:id/env-vars",
    async ({ params, query, orgId }) => {
      return environmentEnvVarService.list(orgId, params.id, query);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      query: listEnvironmentEnvVarsQuerySchema,
      detail: {
        summary:
          "List env-scope env vars. Apply to every service in this environment. Secret values are null unless ?reveal=true.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .put(
    "/:id/env-vars",
    async ({ params, body, orgId }) => {
      return environmentEnvVarService.applyBatch(orgId, params.id, body);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: putEnvironmentEnvVarsInputSchema,
      detail: {
        summary:
          "Atomic batch upsert + delete for env-scope env vars. Override project vars; service vars override these.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/env-vars/bulk-paste",
    async ({ params, body, orgId }) => {
      return environmentEnvVarService.bulkPaste(orgId, params.id, body);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: bulkPasteEnvironmentEnvVarsInputSchema,
      detail: {
        summary:
          "Parse a .env-style payload and apply at env scope. Returns added / updated / unchanged keys.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
