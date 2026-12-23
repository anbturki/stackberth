import {
  buildCallbackInputSchema,
  bulkPasteServiceEnvVarsInputSchema,
  createServiceInputSchema,
  deployServiceInputSchema,
  issueDeployTokenResponseSchema,
  listServiceEnvVarsQuerySchema,
  listServicesQuerySchema,
  putServiceEnvVarsInputSchema,
  tenantCustomDomainSchema,
  updateServiceInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { k8s } from "@aliturki/stackberth-core/clients";
import {
  buildJobsRepository,
  serviceDeploysRepository,
} from "@aliturki/stackberth-db";
import { Elysia } from "elysia";
import * as z from "zod";
import { extractBearerToken } from "../lib/deploy-token";
import { errorMessage, NotFoundError, UnauthorizedError } from "../lib/errors";
import { hostClientForOrg } from "../lib/host-cluster-registry";
import {
  serializeBuildJob,
  serializeBuildJobsWithPipeline,
  serializeDeploy,
  serializeService,
} from "../lib/serialize";
import { sseResponse } from "../lib/sse";
import { authPlugin } from "../plugins/auth.plugin";
import { pipelineEvents } from "../services/pipeline-events.service";
import { serviceService } from "../services/service.service";
import { serviceBuildService } from "../services/service-build.service";
import { serviceCustomDomainService } from "../services/service-custom-domain.service";
import { serviceDeployOrchestrator } from "../services/service-deploy-orchestrator.service";
import { serviceEnvVarService } from "../services/service-env-var.service";
import { serviceRuntimeService } from "../services/service-runtime.service";
import { serviceSourceService } from "../services/service-source.service";

export const servicesRoute = new Elysia({
  prefix: "/api/services",
  tags: ["services"],
})
  .use(authPlugin)
  .post(
    "/",
    async ({ body, orgId, user }) => {
      const row = await serviceService.create(orgId, user.id, body);
      return serializeService(row);
    },
    {
      auth: true,
      body: createServiceInputSchema,
      detail: {
        summary: "Create a service (no deploy yet)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/",
    async ({ query, orgId }) => {
      const rows = await serviceService.list(orgId, query.projectId, {
        slug: query.slug,
        includeArchived: query.includeArchived,
      });
      return rows.map(serializeService);
    },
    {
      auth: true,
      query: listServicesQuerySchema,
      detail: {
        summary:
          "List services in a project. `?slug=<svc>` narrows to a single row (returns 0 or 1).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id",
    async ({ params, orgId }) => {
      // The detail page wants live runtime, so race a bounded pod read (a
      // slow/unreachable tailnet path otherwise stalls bun fetch ~28s); the
      // shared getDetail owns that timeout + the enrichment shape.
      return serviceService.getDetail(orgId, params.id, { live: true });
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Get a service by id; enriched with deployment hostname + latest deploy status",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .put(
    "/:id",
    async ({ params, body, orgId }) => {
      const row = await serviceService.update(orgId, params.id, body);
      return serializeService(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: updateServiceInputSchema,
      detail: {
        summary: "Update mutable fields on a service",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/archive",
    async ({ params, orgId }) => {
      const row = await serviceService.archive(orgId, params.id);
      return serializeService(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Soft-archive a service (sets deletedAt; preserves history)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id",
    async ({ params, orgId, set }) => {
      await serviceService.hardDelete(orgId, params.id);
      set.status = 204;
      return null;
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Delete an app: drain builds, remove synthesized K8s workloads, then hard-delete the hidden 1:1 project wrapper so the FK cascade clears the service, environments, deploys, and build history. Registry images are not cleaned up yet.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/deploy",
    async ({ params, body, orgId }) => {
      const { buildJob } = await serviceDeployOrchestrator.trigger(
        orgId,
        params.id,
        body,
      );
      return buildJob ? serializeBuildJob(buildJob) : null;
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: deployServiceInputSchema,
      detail: {
        summary:
          "Trigger a deploy. builder=dockerfile enqueues a build_job; builder=image synthesizes manifests directly using service.imageRef.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/redeploy",
    async ({ params, body, orgId }) => {
      await serviceDeployOrchestrator.redeploy(orgId, params.id, body);
      return null;
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: deployServiceInputSchema,
      detail: {
        summary:
          "Redeploy without rebuilding. Reuses service.imageRef from the last successful build; only re-applies manifests + env. 409 if no image yet.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/custom-domain",
    async ({ params, body, orgId }) => {
      const row = await serviceCustomDomainService.attach(
        orgId,
        params.id,
        body.domain,
      );
      return serializeService(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: z.object({ domain: tenantCustomDomainSchema }),
      detail: {
        summary:
          "Attach a BYO custom domain. Requires tunnel networking; reserves the domain, then registers it for edge TLS. Poll GET /:id/custom-domain for the DNS records to add + status.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/custom-domain",
    async ({ params, orgId }) => {
      return serviceCustomDomainService.getStatus(orgId, params.id);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Custom-domain status + the DNS records the customer must add (routing CNAME + ownership/validation records).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id/custom-domain",
    async ({ params, orgId }) => {
      await serviceCustomDomainService.remove(orgId, params.id);
      const row = await serviceService.getById(orgId, params.id);
      return serializeService(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Remove the BYO custom domain: deletes the edge registration, then frees the claim.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/deploy-token",
    async ({ params, orgId }) => {
      return serviceBuildService.issueDeployToken(orgId, params.id);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      response: { 200: issueDeployTokenResponseSchema },
      detail: {
        summary:
          "Issue a per-service deploy token. Plaintext returned exactly once; store it in the tenant repo's Actions secrets as STACKBERTH_DEPLOY_TOKEN. Rotates: any prior active token is revoked.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/source/tree",
    async ({ params, query, orgId }) =>
      serviceSourceService.tree(orgId, params.id, query.ref),
    {
      auth: true,
      params: z.object({ id: z.string() }),
      query: z.object({ ref: z.string().optional() }),
      detail: {
        summary:
          "List the app's source files at a ref (defaults to its production branch)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/source/file",
    async ({ params, query, orgId }) =>
      serviceSourceService.file(orgId, params.id, query.path, query.ref),
    {
      auth: true,
      params: z.object({ id: z.string() }),
      query: z.object({
        path: z.string().min(1),
        ref: z.string().optional(),
      }),
      detail: {
        summary:
          "Read one source file at a ref. Binary and oversized files return no text, with the reason.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/builds",
    async ({ params, orgId }) => {
      const rows = await buildJobsRepository.listByService(params.id, orgId, {
        limit: 50,
      });
      return serializeBuildJobsWithPipeline(rows);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "List recent builds for this service (most recent first, capped at 50)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/deploys",
    async ({ params, orgId }) => {
      const rows = await serviceDeploysRepository.listForService(
        params.id,
        orgId,
        20,
      );
      return rows.map(serializeDeploy);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "List recent deploys for this service (most recent first, capped at 20). Includes both build-driven deploys and redeploys; surface the audit trail.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/deploys/:deployId",
    async ({ params, orgId }) => {
      const row = await serviceDeploysRepository.getById(
        params.deployId,
        orgId,
      );
      // Cross-service guard: a valid deploy id from a sibling service must
      // not render under this service's URL (mirrors the build-detail check).
      if (!row || row.serviceId !== params.id) {
        throw new NotFoundError("Deployment not found");
      }
      return serializeDeploy(row);
    },
    {
      auth: true,
      params: z.object({ id: z.string(), deployId: z.string() }),
      detail: {
        summary:
          "Get a single deploy for this service by id (the deployment receipt: status, applied image/host, trigger). Use for a deployment-detail view.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/pipeline-stream",
    async ({ params, orgId, request }) => {
      await serviceService.getById(orgId, params.id);
      return sseResponse(request, (emit) => {
        void Promise.all([
          buildJobsRepository.listByService(params.id, orgId, { limit: 10 }),
          serviceDeploysRepository.listForService(params.id, orgId, 20),
        ])
          .then(async ([builds, deploys]) => {
            emit({
              event: "snapshot",
              data: {
                builds: await serializeBuildJobsWithPipeline(builds),
                deploys: deploys.map(serializeDeploy),
              },
            });
          })
          .catch((err: unknown) =>
            console.error(
              "[pipeline-stream] snapshot failed",
              err instanceof Error ? err.message : err,
            ),
          );
        return pipelineEvents.subscribe(params.id, (ev) => {
          emit({ event: `${ev.kind}-update`, data: ev.data });
        });
      });
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "SSE stream of pipeline state (build + deploy updates) for this service",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/instance-status",
    async ({ params, orgId }) => {
      return serviceRuntimeService.getInstanceSnapshot(params.id, orgId);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Current instance snapshot for this service: status, container readiness, recent events",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/log-stream",
    async ({ params, orgId, request }) => {
      const target = await serviceRuntimeService.resolvePodForLogs(
        params.id,
        orgId,
      );
      return sseResponse(request, (emit) => {
        if (!target) {
          emit({
            event: "log",
            data: {
              line: "No instance yet. Waiting for the deploy to roll out.",
            },
          });
          emit({ event: "done", data: { status: "no-instance" } });
          return () => {};
        }
        let stop: (() => void) | null = null;
        void (async () => {
          try {
            const { client } = await hostClientForOrg(orgId);
            stop = await k8s.streamPodLogs(
              client,
              target.namespace,
              target.podName,
              target.container,
              (line) => emit({ event: "log", data: { line } }),
              { tailLines: 500 },
            );
          } catch (err) {
            emit({
              event: "log",
              data: {
                line: `Log stream error: ${errorMessage(err)}`,
              },
            });
            emit({ event: "done", data: { status: "error" } });
          }
        })();
        return () => {
          if (stop) stop();
        };
      });
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "SSE live tail of the running instance's main container logs. Falls back to a 'no-instance' marker before the deploy rolls out.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/env-vars",
    async ({ params, query, orgId }) => {
      return serviceEnvVarService.list(orgId, params.id, query);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      query: listServiceEnvVarsQuerySchema,
      detail: {
        summary:
          "List env vars for one env on a service. Secret values are null unless ?reveal=true.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .put(
    "/:id/env-vars",
    async ({ params, body, orgId }) => {
      return serviceEnvVarService.applyBatch(orgId, params.id, body);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: putServiceEnvVarsInputSchema,
      detail: {
        summary:
          "Atomic batch upsert + delete for one (service, env). Other keys in the same env are untouched.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/env-vars/bulk-paste",
    async ({ params, body, orgId }) => {
      return serviceEnvVarService.bulkPaste(orgId, params.id, body);
    },
    {
      auth: true,
      params: z.object({ id: z.string() }),
      body: bulkPasteServiceEnvVarsInputSchema,
      detail: {
        summary:
          "Parse a .env-style payload and apply. Returns added / updated / unchanged keys for the UI to render a diff.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/build-callback",
    async ({ params, body, request }) => {
      const token = extractBearerToken(request.headers.get("authorization"));
      if (!token) throw new UnauthorizedError("missing deploy token");
      return serviceBuildService.acceptBuildCallback(params.id, token, body);
    },
    {
      params: z.object({ id: z.string() }),
      body: buildCallbackInputSchema,
      detail: {
        summary:
          "Build-callback for the tenant's GHA workflow. Bearer-auth via the per-service deploy token; updates imageRef and triggers a push deploy. Idempotent on (service, commitSha).",
      },
    },
  );
