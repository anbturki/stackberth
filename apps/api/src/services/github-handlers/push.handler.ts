// push handler: for each matching service, enqueue a build_job and
// supersede prior in-flight serviceDeploys so the latest push wins.
//
// The handler is silent on pushes that don't match any service (e.g.
// branches we don't watch, repos that no service is wired to). Silence
// is a successful no-op, not an error.

import {
  DEPLOY_TRIGGER,
  type OrgId,
} from "@aliturki/stackberth-common/schemas";
import type { GithubWebhookEventRow } from "@aliturki/stackberth-db";
import {
  serviceDeploysRepository,
  servicesRepository,
} from "@aliturki/stackberth-db";
import { buildOrchestratorService } from "../build-orchestrator.service";

type PushPayload = {
  ref?: unknown;
  after?: unknown;
  deleted?: unknown;
  installation?: { id?: unknown };
  repository?: { full_name?: unknown };
  head_commit?: {
    message?: unknown;
    author?: { username?: unknown };
  };
};

function extract(row: GithubWebhookEventRow): {
  branch: string;
  sha: string;
  installationId: number;
  repoFullName: string;
  commitMessage: string | null;
  commitAuthorLogin: string | null;
} | null {
  const payload = row.payload as PushPayload | null;
  if (!payload || typeof payload !== "object") return null;
  // GitHub fires push with deleted=true on branch deletion; that's not a
  // deploy trigger.
  if (payload.deleted === true) return null;
  const ref = typeof payload.ref === "string" ? payload.ref : null;
  const sha = typeof payload.after === "string" ? payload.after : null;
  const installationId =
    typeof payload.installation?.id === "number"
      ? payload.installation.id
      : null;
  const repoFullName =
    typeof payload.repository?.full_name === "string"
      ? payload.repository.full_name
      : null;
  if (!ref || !sha || !installationId || !repoFullName) return null;
  if (!ref.startsWith("refs/heads/")) return null; // tags, etc.
  const commitMessage =
    typeof payload.head_commit?.message === "string"
      ? payload.head_commit.message
      : null;
  const commitAuthorLogin =
    typeof payload.head_commit?.author?.username === "string"
      ? payload.head_commit.author.username
      : null;
  return {
    branch: ref.slice("refs/heads/".length),
    sha,
    installationId,
    repoFullName,
    commitMessage,
    commitAuthorLogin,
  };
}

export const pushHandler = {
  eventType: "push",
  name: "push-autodeploy",
  async handle(row: GithubWebhookEventRow): Promise<void> {
    const parsed = extract(row);
    if (!parsed) return;
    const services = await servicesRepository.findByRepoForPush(
      parsed.installationId,
      parsed.repoFullName,
      parsed.branch,
    );
    for (const service of services) {
      // Supersede any in-flight service_deploy rows so the Deploys tab
      // doesn't show stale rollouts from a prior push.
      await serviceDeploysRepository.supersedeInFlightForService(service.id);
      // Enqueue a build_job. The orchestrator does its own supersede of
      // prior build_jobs inside enqueue, so double-push within seconds
      // collapses cleanly.
      try {
        await buildOrchestratorService.enqueue(
          service.organizationId as OrgId,
          service.id,
          {
            commitSha: parsed.sha,
            commitMessage: parsed.commitMessage ?? null,
            commitAuthorLogin: parsed.commitAuthorLogin ?? null,
            branch: parsed.branch,
            triggeredBy: DEPLOY_TRIGGER.PUSH,
          },
        );
      } catch (err) {
        console.error(
          "[push-handler] enqueue failed",
          service.id,
          err instanceof Error ? err.message : err,
        );
      }
    }
  },
};
