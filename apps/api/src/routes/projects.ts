import {
  createEnvironmentInputSchema,
  createProjectInputSchema,
  listProjectsQuerySchema,
  updateEnvironmentInputSchema,
  updateProjectInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import * as z from "zod";
import { serializeEnvironment, serializeProject } from "../lib/serialize";
import { authPlugin } from "../plugins/auth.plugin";
import { appListService } from "../services/app-list.service";
import { projectService } from "../services/project.service";

export const projectsRoute = new Elysia({
  prefix: "/api/projects",
  tags: ["projects"],
})
  .use(authPlugin)
  .post(
    "/",
    async ({ body, orgId, user }) => {
      const { project, environments } = await projectService.create(
        orgId,
        user.id,
        body,
      );
      return {
        project: serializeProject(project),
        environments: environments.map(serializeEnvironment),
      };
    },
    {
      auth: true,
      body: createProjectInputSchema,
      detail: {
        summary:
          "Create a project. Auto-creates the production environment. Cluster is admin-assigned (hidden from tenant input).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/",
    async ({ orgId, query }) => {
      return appListService.list(orgId, { deleted: query.deleted });
    },
    {
      auth: true,
      query: listProjectsQuerySchema,
      detail: {
        summary:
          "List apps (one row per service) for the active organization, each enriched with visibility, public hostname, source, rolled-up runtime status, and the owning project's slug + display name for a grouping chip. Default: active only. `?deleted=true` returns archived services for the Deleted view.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/options",
    async ({ orgId }) => {
      const rows = await projectService.list(orgId);
      return rows.map((p) => ({
        id: p.id,
        slug: p.slug,
        displayName: p.displayName,
      }));
    },
    {
      auth: true,
      detail: {
        summary:
          "List active projects as lightweight {id, slug, displayName} options for a picker (e.g. choosing an existing project when creating an app or database).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id",
    async ({ params, orgId }) => {
      const { project, environments } = await projectService.getById(
        orgId,
        params.id,
      );
      return {
        project: serializeProject(project),
        environments: environments.map(serializeEnvironment),
      };
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Get a project by id, including its environments",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/by-slug/:slug",
    async ({ params, orgId }) => {
      const { project, environments } = await projectService.getBySlug(
        orgId,
        params.slug,
      );
      return {
        project: serializeProject(project),
        environments: environments.map(serializeEnvironment),
      };
    },
    {
      auth: true,
      params: z.object({ slug: z.string() }),
      detail: {
        summary: "Get a project by slug, including its environments",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .put(
    "/:id",
    async ({ params, body, orgId }) => {
      const row = await projectService.update(orgId, params.id, body);
      return serializeProject(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: updateProjectInputSchema,
      detail: {
        summary: "Update mutable fields on a project (currently displayName)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/delete",
    async ({ params, orgId }) => {
      const row = await projectService.softDelete(orgId, params.id);
      return serializeProject(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Delete a project (soft delete via deletedAt). Recoverable via /restore until hard delete is supported. Running services keep serving.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/restore",
    async ({ params, orgId }) => {
      const row = await projectService.restore(orgId, params.id);
      return serializeProject(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Restore a previously soft-deleted project. 404 if the project is already active or doesn't exist for this org.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/environments",
    async ({ params, orgId }) => {
      const rows = await projectService.listEnvironments(orgId, params.id);
      return rows.map(serializeEnvironment);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "List environments for a project. Production env is auto-created at project create time; non-prod envs created via POST.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/environments",
    async ({ params, body, orgId }) => {
      const row = await projectService.createEnvironment(
        orgId,
        params.id,
        body,
      );
      return serializeEnvironment(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: createEnvironmentInputSchema,
      detail: {
        summary:
          "Create a non-production environment in this project. isProduction is reserved for the auto-created prod env.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .patch(
    "/:id/environments/:envId",
    async ({ params, body, orgId }) => {
      const row = await projectService.updateEnvironment(
        orgId,
        params.id,
        params.envId,
        body,
      );
      return serializeEnvironment(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string(), envId: z.string() }),
      body: updateEnvironmentInputSchema,
      detail: {
        summary:
          "Rename an environment or change its display name. Renaming a non-prod env's slug changes its synthesized hostnames.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id/environments/:envId",
    async ({ params, orgId }) => {
      await projectService.deleteEnvironment(orgId, params.id, params.envId);
      return null;
    },
    {
      auth: true,
      params: z.object({ id: z.string(), envId: z.string() }),
      detail: {
        summary:
          "Delete a non-production environment. 409 if any env vars/deploys/builds/managed services/templates/group values still reference it.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
