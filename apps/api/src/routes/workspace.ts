import { METER_KINDS } from "@aliturki/stackberth-common/constants";
import {
  limitIncreaseRequestInputSchema,
  spendCapInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import * as z from "zod";
import { authPlugin } from "../plugins/auth.plugin";
import { limitIncreaseService } from "../services/limit-increase.service";
import { spendCapService } from "../services/spend-cap.service";
import { workspaceLimitsService } from "../services/workspace-limits.service";
import { workspaceUsageService } from "../services/workspace-usage.service";

export const workspaceRoute = new Elysia({
  prefix: "/api/workspace",
  tags: ["workspace"],
})
  .use(authPlugin)
  .get("/limits", ({ orgId }) => workspaceLimitsService.get(orgId), {
    auth: true,
    detail: {
      summary: "Read the active workspace's resource plan and limits ceiling",
      security: [{ bearerAuth: [] }],
    },
  })
  .get("/usage", ({ orgId }) => workspaceUsageService.get(orgId), {
    auth: true,
    detail: {
      summary:
        "Read the active workspace's usage: per-meter used vs limit + status, per-app breakdown, and the reset window",
      security: [{ bearerAuth: [] }],
    },
  })
  .post(
    "/limit-increase",
    ({ orgId, user, body }) =>
      limitIncreaseService.create(orgId, user.id, body),
    {
      auth: true,
      body: limitIncreaseRequestInputSchema,
      detail: {
        summary: "Request an increase to a usage limit for the workspace",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .put("/spend-cap", ({ orgId, body }) => spendCapService.set(orgId, body), {
    auth: true,
    body: spendCapInputSchema,
    detail: {
      summary:
        "Set a self-imposed spend cap on a meter (opt-in ceiling with optional pause-at-cap)",
      security: [{ bearerAuth: [] }],
    },
  })
  .delete(
    "/spend-cap",
    async ({ orgId, query }) => ({
      removed: await spendCapService.clear(orgId, query.meterKind),
    }),
    {
      auth: true,
      query: z.object({ meterKind: z.enum(METER_KINDS) }),
      detail: {
        summary: "Remove a self-imposed spend cap from a meter",
        security: [{ bearerAuth: [] }],
      },
    },
  );
