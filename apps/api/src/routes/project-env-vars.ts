import {
  bulkPasteProjectEnvVarsInputSchema,
  listProjectEnvVarsQuerySchema,
  putProjectEnvVarsInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import * as z from "zod";
import { authPlugin } from "../plugins/auth.plugin";
import { projectEnvVarService } from "../services/project-env-var.service";

export const projectEnvVarsRoute = new Elysia({
  prefix: "/api/projects",
  tags: ["project-env-vars"],
})
  .use(authPlugin)
  .get(
    "/:id/env-vars",
    async ({ params, query, orgId }) => {
      return projectEnvVarService.list(orgId, params.id, query);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      query: listProjectEnvVarsQuerySchema,
      detail: {
        summary:
          "List project-scope env vars. Apply to every env + service in the project. Secret values are null unless ?reveal=true.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .put(
    "/:id/env-vars",
    async ({ params, body, orgId }) => {
      return projectEnvVarService.applyBatch(orgId, params.id, body);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: putProjectEnvVarsInputSchema,
      detail: {
        summary:
          "Atomic batch upsert + delete for project-scope env vars. Service vars override these on collision.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/env-vars/bulk-paste",
    async ({ params, body, orgId }) => {
      return projectEnvVarService.bulkPaste(orgId, params.id, body);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: bulkPasteProjectEnvVarsInputSchema,
      detail: {
        summary:
          "Parse a .env-style payload and apply at project scope. Returns added / updated / unchanged keys.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
