import {
  createTenantInputSchema,
  updateTenantInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import * as z from "zod";
import { serializeTenant } from "../../lib/serialize";
import { adminPlugin } from "../../plugins/admin.plugin";
import { tenantService } from "../../services/tenant.service";
import { reconcileTenantCustomHostname } from "../../services/tenant-domain-sync.service";
import { probeTenantDomains } from "../../services/tenant-probe.service";

export const adminTenantsRoute = new Elysia({
  prefix: "/api/admin/tenants",
  tags: ["admin"],
})
  .use(adminPlugin)
  .get(
    "/",
    async () => {
      const rows = await tenantService.listAll();
      return rows.map(serializeTenant);
    },
    {
      requirePlatformAdmin: true,
      detail: {
        summary: "Cross-org tenant listing",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id",
    async ({ params }) =>
      serializeTenant(await tenantService.getById(params.id)),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Get a tenant by id",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/",
    async ({ body }) => serializeTenant(await tenantService.create(body)),
    {
      requirePlatformAdmin: true,
      body: createTenantInputSchema,
      detail: {
        summary: "Create a tenant",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .put(
    "/:id",
    async ({ params, body }) =>
      serializeTenant(await tenantService.update(params.id, body)),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      body: updateTenantInputSchema,
      detail: {
        summary: "Update a tenant",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id",
    async ({ params }) => {
      await tenantService.softDelete(params.id);
      return { ok: true };
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Soft-delete a tenant (platform tenant cannot be deleted)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/sync-domain",
    async ({ params }) => {
      await tenantService.getById(params.id);
      return reconcileTenantCustomHostname(params.id);
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Re-register and refresh verification status of this tenant's CF custom hostname",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/probe",
    async ({ params }) =>
      probeTenantDomains(await tenantService.getById(params.id)),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Probe each public domain (subdomain + customDomain) with HEAD + 5s timeout",
        security: [{ bearerAuth: [] }],
      },
    },
  );
