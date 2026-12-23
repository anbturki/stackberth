import {
  createTemplateInputSchema,
  createTemplateVersionInputSchema,
  updateTemplateInputSchema,
  updateTemplateVersionInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import { serializeTemplate, serializeTemplateVersion } from "../lib/serialize";
import { authPlugin } from "../plugins/auth.plugin";
import { templateService } from "../services/template.service";

export const templatesRoute = new Elysia({
  prefix: "/api/templates",
  tags: ["templates"],
})
  .use(authPlugin)
  .post(
    "/",
    async ({ body, orgId, user }) => {
      const row = await templateService.create(orgId, user.id, body);
      return serializeTemplate(row);
    },
    {
      auth: true,
      body: createTemplateInputSchema,
      detail: {
        summary:
          "Create a new template in this organization. Templates start with zero versions; publish the first version via POST /api/templates/:id/versions.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/",
    async ({ orgId }) => {
      const rows = await templateService.list(orgId);
      return rows.map(serializeTemplate);
    },
    {
      auth: true,
      detail: {
        summary:
          "List templates visible to this organization: its own + every public template + every builtin (orgId NULL).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id",
    async ({ params, orgId }) => {
      const row = await templateService.getById(orgId, params.id);
      return serializeTemplate(row);
    },
    {
      auth: true,
      detail: {
        summary: "Get a template by id (visibility-checked).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .patch(
    "/:id",
    async ({ params, body, orgId }) => {
      const row = await templateService.update(orgId, params.id, body);
      return serializeTemplate(row);
    },
    {
      auth: true,
      body: updateTemplateInputSchema,
      detail: {
        summary: "Update template metadata. Only the owning org can edit.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id",
    async ({ params, orgId }) => {
      const row = await templateService.delete(orgId, params.id);
      return serializeTemplate(row);
    },
    {
      auth: true,
      detail: {
        summary:
          "Soft-delete a template. Existing instances continue to run; the template hides from the catalog.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/versions",
    async ({ params, orgId }) => {
      const rows = await templateService.listVersions(orgId, params.id);
      return rows.map(serializeTemplateVersion);
    },
    {
      auth: true,
      detail: {
        summary:
          "List versions for a template (excludes removed). Visibility follows the template's.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/versions",
    async ({ params, body, orgId }) => {
      const row = await templateService.createVersion(orgId, params.id, body);
      return serializeTemplateVersion(row);
    },
    {
      auth: true,
      body: createTemplateVersionInputSchema,
      detail: {
        summary:
          "Publish a new version of an owned template. Existing instances stay on their pinned version until explicitly upgraded.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .patch(
    "/:id/versions/:versionId",
    async ({ params, body, orgId }) => {
      const row = await templateService.updateVersion(
        orgId,
        params.id,
        params.versionId,
        body,
      );
      return serializeTemplateVersion(row);
    },
    {
      auth: true,
      body: updateTemplateVersionInputSchema,
      detail: {
        summary:
          "Deprecate or remove a template version. Deprecated hides from the catalog but existing installs keep running; removed fails new installs of that version.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
