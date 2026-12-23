import {
  bindDeviceIntentInputSchema,
  bootstrapCredentialsResponseSchema,
  fetchBootstrapCredentialsInputSchema,
  fetchJoinCredentialsInputSchema,
  handbackInputSchema,
  reportBootstrapProgressInputSchema,
} from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import { sessionPlugin } from "../plugins/auth.plugin";
import { clusterBootstrapService } from "../services/cluster-bootstrap.service";
import { clusterNodeService } from "../services/cluster-node.service";
import { deviceAuthService } from "../services/device-auth.service";

export const clusterBootstrapRoute = new Elysia({
  prefix: "/api/cluster-bootstrap",
  tags: ["cluster-bootstrap"],
})
  .use(sessionPlugin)
  .post(
    "/bind-intent",
    async ({ body }) => {
      const result = await deviceAuthService.bindIntent({
        userCode: body.userCode,
        hostClusterId: body.hostClusterId,
        role: body.role,
        preflightSummary: body.preflightSummary,
      });
      return { ok: true, ...result };
    },
    {
      body: bindDeviceIntentInputSchema,
      detail: {
        summary:
          "Bind an in-flight device-auth user_code to a host cluster so the admin approval is one-click. Called by install.sh after /api/auth/device/code.",
      },
    },
  )
  .post(
    "/issue",
    async ({ body, userId }) => {
      return clusterBootstrapService.fetchCredentials({
        deviceCode: body.deviceCode,
        userId,
      });
    },
    {
      requireSession: true,
      body: fetchBootstrapCredentialsInputSchema,
      response: { 200: bootstrapCredentialsResponseSchema },
      detail: {
        summary:
          "Single-use: fetch decrypted Tailscale OAuth + kubeconfig for the bound host cluster",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/issue-join",
    async ({ body, userId }) => {
      return clusterNodeService.issueJoinCredentials({
        deviceCode: body.deviceCode,
        userId,
        hostname: body.hostname,
      });
    },
    {
      requireSession: true,
      body: fetchJoinCredentialsInputSchema,
      detail: {
        summary:
          "Single-use: agent fetches K3s join URL+token and Tailscale auth-key to join an active cluster",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/progress",
    async ({ body, userId }) => {
      await clusterBootstrapService.reportProgress({
        deviceCode: body.deviceCode,
        userId,
        stage: body.stage,
        status: body.status,
        message: body.message,
        durationMs: body.durationMs,
      });
      return { ok: true };
    },
    {
      requireSession: true,
      body: reportBootstrapProgressInputSchema,
      detail: {
        summary:
          "install.sh reports stage start/end/error during cluster bootstrap; session-authed.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/handback",
    async ({ body, userId }) => {
      return clusterBootstrapService.handback({
        deviceCode: body.deviceCode,
        userId,
        kubeconfigYaml: body.kubeconfigYaml,
        k3sJoinToken: body.k3sJoinToken,
      });
    },
    {
      requireSession: true,
      body: handbackInputSchema,
      detail: {
        summary:
          "Single-use: init.sh pushes the new K3s admin kubeconfig back; cluster transitions to 'active'",
        security: [{ bearerAuth: [] }],
      },
    },
  );
