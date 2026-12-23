import { createCredentialSchema } from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import * as z from "zod";
import { serializeCredential } from "../lib/serialize";
import { authPlugin } from "../plugins/auth.plugin";
import { credentialService } from "../services/credential.service";

export const credentialsRoute = new Elysia({
  prefix: "/api/credentials",
  tags: ["credentials"],
})
  .use(authPlugin)
  .post(
    "/",
    async ({ body, orgId }) => {
      const row = await credentialService.create(orgId, body);
      return serializeCredential(row);
    },
    {
      auth: true,
      body: createCredentialSchema,
      detail: {
        summary: "Create a provider credential",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/",
    async ({ orgId }) => {
      const rows = await credentialService.list(orgId);
      return rows.map(serializeCredential);
    },
    {
      auth: true,
      detail: {
        summary: "List provider credentials for the active org",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id",
    async ({ params, orgId }) => {
      await credentialService.remove(orgId, params.id);
      return { ok: true };
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Delete a provider credential",
        security: [{ bearerAuth: [] }],
      },
    },
  );
