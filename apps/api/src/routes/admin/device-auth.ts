import {
  approveDeviceInputSchema,
  denyDeviceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import {
  deviceAuthIntentsRepository,
  deviceCodesRepository,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import { Elysia } from "elysia";
import * as z from "zod";
import { NotFoundError } from "../../lib/errors";
import { adminPlugin } from "../../plugins/admin.plugin";
import { deviceAuthService } from "../../services/device-auth.service";

export const adminDeviceAuthRoute = new Elysia({
  prefix: "/api/admin/device-auth",
  tags: ["admin"],
})
  .use(adminPlugin)
  .get(
    "/by-code/:userCode",
    async ({ params }) => {
      const cleanCode = params.userCode.replace(/-/g, "");
      const row = await deviceCodesRepository.getPendingByUserCode(cleanCode);
      if (!row) throw new NotFoundError("DeviceCode");
      const intent = await deviceAuthIntentsRepository.getByUserCode(cleanCode);
      const cluster = intent
        ? await hostClustersRepository.getById(intent.hostClusterId)
        : null;
      return {
        userCode: row.userCode,
        status: row.status,
        clientId: row.clientId,
        scope: row.scope,
        expiresAt: row.expiresAt.toISOString(),
        requestedRole: intent?.requestedRole ?? null,
        preflightSummary: intent?.preflightSummary ?? null,
        boundCluster: cluster
          ? {
              id: cluster.id,
              slug: cluster.slug,
              displayName: cluster.displayName,
              tenantId: cluster.tenantId,
              provider: cluster.provider,
              region: cluster.region,
              bootstrapState: cluster.bootstrapState,
            }
          : null,
      };
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ userCode: z.string() }),
      detail: {
        summary:
          "Get a pending device-auth request by user code, plus the cluster install.sh bound it to (if any)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/approve",
    async ({ body, request, user }) => {
      const result = await deviceAuthService.approve({
        userCode: body.userCode,
        approvedByUserId: user.id,
        requestHeaders: request.headers,
      });
      return { ok: true, ...result };
    },
    {
      requirePlatformAdmin: true,
      body: approveDeviceInputSchema,
      detail: {
        summary:
          "Approve a device-auth request; bound host cluster comes from the install-time intent.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/deny",
    async ({ body, request }) => {
      await deviceAuthService.deny({
        userCode: body.userCode,
        requestHeaders: request.headers,
      });
      return { ok: true };
    },
    {
      requirePlatformAdmin: true,
      body: denyDeviceInputSchema,
      detail: {
        summary: "Deny a device-auth request",
        security: [{ bearerAuth: [] }],
      },
    },
  );
