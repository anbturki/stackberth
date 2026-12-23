import {
  createManagedServiceInputSchema,
  listManagedServicesQuerySchema,
  updateManagedServiceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import { serializeManagedService } from "../lib/serialize";
import { authPlugin } from "../plugins/auth.plugin";
import { managedServiceService } from "../services/managed-service.service";

export const managedServicesRoute = new Elysia({
  prefix: "/api/managed-services",
  tags: ["managed-services"],
})
  .use(authPlugin)
  .post(
    "/",
    async ({ body, orgId, user }) => {
      const row = await managedServiceService.create(orgId, user.id, body);
      return serializeManagedService(row);
    },
    {
      auth: true,
      body: createManagedServiceInputSchema,
      detail: {
        summary:
          "Create a first-class managed service (Postgres / Valkey / Object Store).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/",
    async ({ query, orgId }) => {
      if (query.projectId) {
        const rows = await managedServiceService.listByProject(
          orgId,
          query.projectId,
        );
        return rows.map(serializeManagedService);
      }
      const enriched = await managedServiceService.listByOrgWithProject(orgId);
      return enriched.map(({ row, project }) => ({
        ...serializeManagedService(row),
        projectSlug: project.slug,
        projectDisplayName: project.displayName,
      }));
    },
    {
      auth: true,
      query: listManagedServicesQuerySchema,
      detail: {
        summary:
          "List managed services. Pass projectId to scope to a project; omit to list every managed service in the org.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id",
    async ({ params, orgId }) => {
      const row = await managedServiceService.getById(orgId, params.id);
      return serializeManagedService(row);
    },
    {
      auth: true,
      detail: {
        summary: "Get a managed service by id.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/credentials",
    async ({ params, orgId }) => {
      return managedServiceService.getCredentials(orgId, params.id);
    },
    {
      auth: true,
      detail: {
        summary:
          "Get retrievable credentials for a managed service. Returns the kind-specific credentials payload: Postgres returns username + password + databaseName + host + port + databaseUrl; Valkey returns username (default) + password + host + port + databaseUrl; Object Storage returns accessKeyId + secretAccessKey + bucketName + region + endpoint. Returns null if the kind has no credentials registered yet.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .patch(
    "/:id",
    async ({ params, body, orgId }) => {
      const row = await managedServiceService.update(orgId, params.id, body);
      return serializeManagedService(row);
    },
    {
      auth: true,
      body: updateManagedServiceInputSchema,
      detail: {
        summary:
          "Update display name, attach policy, env-var key, or network access of a managed service (HEALTHY rows trigger env-var reconcile on each consuming service).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id",
    async ({ params, orgId }) => {
      const row = await managedServiceService.delete(orgId, params.id);
      return serializeManagedService(row);
    },
    {
      auth: true,
      detail: {
        summary:
          "Delete a managed service: detaches injected env vars from consuming services, destroys the synth artifacts (CNPG Cluster / Valkey StatefulSet+PVC / R2 bucket+token), then soft-deletes the row. Object-store delete returns 409 if the bucket is not empty.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/rotate-password",
    async ({ params, orgId }) => {
      const result = await managedServiceService.rotatePostgresPassword(
        orgId,
        params.id,
      );
      return {
        managedService: serializeManagedService(result.managedService),
        rotatedAt: result.rotatedAt,
        attachedServices: result.attachedServices,
      };
    },
    {
      auth: true,
      detail: {
        summary:
          "Rotate the owner-role password for a managed Postgres. Writes a fresh basic-auth Secret, reconciles via CNPG spec.managed.roles, then re-injects DATABASE_URL into attached services (which redeploy automatically per their envChangeStrategy). 409 if a rotation is already in progress; 422 if the kind is not postgres.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
