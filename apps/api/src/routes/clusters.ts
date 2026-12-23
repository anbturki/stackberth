import {
  createClusterInputSchema,
  POD_LOG_SCOPE,
  updateClusterTierInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { clustersRepository } from "@aliturki/stackberth-db";
import { Elysia } from "elysia";
import * as z from "zod";
import { NotFoundError } from "../lib/errors";
import { serializeCluster } from "../lib/serialize";
import { sseResponse } from "../lib/sse";
import { authPlugin } from "../plugins/auth.plugin";
import { clusterService } from "../services/cluster.service";
import {
  activityStreamKey,
  buildFeed,
  clusterActivityEvents,
} from "../services/cluster-activity.service";
import { clusterEvents, streamKey } from "../services/cluster-events.service";
import { githubService } from "../services/github.service";

export const clustersRoute = new Elysia({
  prefix: "/api/clusters",
  tags: ["clusters"],
})
  .use(authPlugin)
  .post(
    "/",
    async ({ body, orgId }) => {
      const row = await clusterService.create(orgId, body);
      return serializeCluster(row);
    },
    {
      auth: true,
      body: createClusterInputSchema,
      detail: {
        summary: "Create a per-project vCluster on the host K3s",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/",
    async ({ orgId }) => {
      const rows = await clusterService.list(orgId);
      return rows.map(serializeCluster);
    },
    {
      auth: true,
      detail: {
        summary: "List clusters for the active org",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id",
    async ({ params, orgId }) => {
      const row = await clusterService.getWithRefreshedStatus(orgId, params.id);
      if (!row) throw new NotFoundError("Cluster");
      return serializeCluster(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Get cluster + refresh status from live ArgoCD state",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/stream",
    async ({ params, orgId, request }) => {
      // 404 before opening the stream so the browser sees a real error
      // instead of an EventSource that connects and immediately closes.
      const initial = await clustersRepository.getById(params.id, orgId);
      if (!initial) throw new NotFoundError("Cluster");
      const key = streamKey(orgId, params.id);
      return sseResponse(request, (emit) => {
        emit({ event: "cluster", data: serializeCluster(initial) });
        return clusterEvents.subscribe(key, (event) => {
          emit({ event: "cluster", data: event });
        });
      });
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "SSE stream of cluster status updates",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/activity/stream",
    async ({ params, query, orgId, request }) => {
      const exists = await clustersRepository.getById(params.id, orgId);
      if (!exists) throw new NotFoundError("Cluster");
      const scope = query.logs ?? POD_LOG_SCOPE.FAILING;
      const key = activityStreamKey(orgId, params.id, scope);
      return sseResponse(request, (emit) => {
        // Send the current snapshot synchronously on connect so the UI
        // doesn't sit empty for one tick.
        void buildFeed(orgId, params.id, scope).then((feed) => {
          if (feed) emit({ event: "activity", data: feed });
        });
        return clusterActivityEvents.subscribe(key, (feed) => {
          emit({ event: "activity", data: feed });
        });
      });
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      query: z.object({
        logs: z
          .enum([POD_LOG_SCOPE.OFF, POD_LOG_SCOPE.FAILING, POD_LOG_SCOPE.ALL])
          .optional(),
      }),
      detail: {
        summary:
          "SSE stream of cluster activity (k8s events + ArgoCD + Longhorn + pod logs)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .put(
    "/:id/tier",
    async ({ params, body, orgId }) => {
      const row = await clusterService.changeTier(orgId, params.id, body.tier);
      return serializeCluster(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: updateClusterTierInputSchema,
      detail: {
        summary:
          "Change cluster tier; re-applies with the tier's resource profile",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/github/install-url",
    async ({ params, orgId, user }) => {
      const url = await githubService.getInstallUrl(orgId, user.id, {
        clusterId: params.id,
      });
      return { url };
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Signed GitHub App install URL for this cluster's org",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id",
    async ({ params, orgId }) => {
      await clusterService.remove(orgId, params.id);
      return { ok: true };
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Delete cluster + cascade ArgoCD Applications",
        security: [{ bearerAuth: [] }],
      },
    },
  );
