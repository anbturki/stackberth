// Platform-admin-only cluster endpoints. Cross-org by design: an admin
// edits overrides for any tenant cluster regardless of their active org.
// The admin macro guards each handler with the Better Auth role check.

import { updateResourceOverridesInputSchema } from "@aliturki/stackberth-common/schemas";
import { clustersRepository } from "@aliturki/stackberth-db";
import { Elysia } from "elysia";
import * as z from "zod";
import { NotFoundError } from "../../lib/errors";
import { serializeCluster } from "../../lib/serialize";
import { adminPlugin } from "../../plugins/admin.plugin";
import { clusterService } from "../../services/cluster.service";

export const adminClustersRoute = new Elysia({
  prefix: "/api/admin/clusters",
  tags: ["admin"],
})
  .use(adminPlugin)
  .get(
    "/",
    async () => {
      const rows = await clusterService.listAll();
      return rows.map(serializeCluster);
    },
    {
      requirePlatformAdmin: true,
      detail: {
        summary: "Cross-org cluster listing",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id",
    async ({ params }) => {
      const row = await clustersRepository.getByIdUnscoped(params.id);
      if (!row) throw new NotFoundError("Cluster");
      return serializeCluster(row);
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Get any cluster (cross-org)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .put(
    "/:id/resource-overrides",
    async ({ params, body }) => {
      const row = await clusterService.setResourceOverrides(
        params.id,
        body.resourceOverrides,
      );
      if (!row) throw new NotFoundError("Cluster");
      return serializeCluster(row);
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      body: updateResourceOverridesInputSchema,
      detail: {
        summary:
          "Set/clear resource overrides on a vCluster deploy target (dormant `clusters` table). NOT the tenant's live namespace quota - use PATCH /api/admin/host-clusters/:id (tier + resourceOverrides) for that. Admin only.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
