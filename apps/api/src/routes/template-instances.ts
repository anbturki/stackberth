import {
  createTemplateInstanceInputSchema,
  listTemplateInstancesQuerySchema,
  updateTemplateInstanceInputSchema,
  upgradeTemplateInstanceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import { serializeTemplateInstance } from "../lib/serialize";
import { authPlugin } from "../plugins/auth.plugin";
import { templateInstanceService } from "../services/template-instance.service";

export const templateInstancesRoute = new Elysia({
  prefix: "/api/template-instances",
  tags: ["template-instances"],
})
  .use(authPlugin)
  .post(
    "/",
    async ({ body, orgId }) => {
      const row = await templateInstanceService.create(orgId, body);
      return serializeTemplateInstance(row);
    },
    {
      auth: true,
      body: createTemplateInstanceInputSchema,
      detail: {
        summary:
          "Install a template into a project environment. Resolves the template version, merges the supplied overrides over the base spec, generates any declared secrets, writes the row, then asynchronously synthesizes + applies the K8s objects into the env namespace and writes connection env vars onto attached services.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/",
    async ({ query, orgId }) => {
      const rows = await templateInstanceService.listByProject(
        orgId,
        query.projectId,
      );
      return rows.map(serializeTemplateInstance);
    },
    {
      auth: true,
      query: listTemplateInstancesQuerySchema,
      detail: {
        summary: "List template instances in a project.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id",
    async ({ params, orgId }) => {
      const row = await templateInstanceService.getById(orgId, params.id);
      return serializeTemplateInstance(row);
    },
    {
      auth: true,
      detail: {
        summary: "Get a template instance by id.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .patch(
    "/:id",
    async ({ params, body, orgId }) => {
      const row = await templateInstanceService.update(orgId, params.id, body);
      return serializeTemplateInstance(row);
    },
    {
      auth: true,
      body: updateTemplateInstanceInputSchema,
      detail: {
        summary:
          "Update a template instance's displayName, overrides, or attach policy. Triggers an async re-apply of the K8s objects so changes propagate to the running pod.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/upgrade",
    async ({ params, body, orgId }) => {
      const row = await templateInstanceService.upgrade(orgId, params.id, body);
      return serializeTemplateInstance(row);
    },
    {
      auth: true,
      body: upgradeTemplateInstanceInputSchema,
      detail: {
        summary:
          "Pin this template instance to a different version of the same template. Triggers an async re-apply.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id",
    async ({ params, orgId }) => {
      const row = await templateInstanceService.delete(orgId, params.id);
      return serializeTemplateInstance(row);
    },
    {
      auth: true,
      detail: {
        summary:
          "Delete a template instance: unwires injected connection env vars from attached services, deletes the K8s objects in the env namespace, then soft-deletes the row.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
