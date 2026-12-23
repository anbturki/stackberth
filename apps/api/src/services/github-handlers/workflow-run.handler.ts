// workflow_run handler: surfaces the GHA build progress on the matching
// in-flight serviceDeploy. Two effects:
//
// 1. Attach the run URL to statusMessage as soon as the run starts so
//    the UI can deep-link.
// 2. On conclusion=failure|cancelled|timed_out, flip the in-flight
//    deploy to FAILED with the run URL as message.
//
// The deploy row was created by the build-callback; this handler
// only enriches/updates it. If no in-flight row exists for the (service,
// sha) pair the handler is a no-op - the build may have completed
// before the workflow_run completed event arrived, or the service
// doesn't watch this branch.

import { DEPLOY_STATUS } from "@aliturki/stackberth-common/schemas";
import type { GithubWebhookEventRow } from "@aliturki/stackberth-db";
import {
  serviceDeploysRepository,
  servicesRepository,
} from "@aliturki/stackberth-db";
import { githubStatusService } from "../github-status.service";

type WorkflowRunPayload = {
  action?: unknown;
  installation?: { id?: unknown };
  repository?: { full_name?: unknown };
  workflow_run?: {
    head_branch?: unknown;
    head_sha?: unknown;
    html_url?: unknown;
    status?: unknown;
    conclusion?: unknown;
  };
};

function extract(row: GithubWebhookEventRow): {
  installationId: number;
  repoFullName: string;
  branch: string;
  sha: string;
  runUrl: string;
  action: string;
  status: string | null;
  conclusion: string | null;
} | null {
  const payload = row.payload as WorkflowRunPayload | null;
  if (!payload || typeof payload !== "object") return null;
  const action = typeof payload.action === "string" ? payload.action : null;
  const installationId =
    typeof payload.installation?.id === "number"
      ? payload.installation.id
      : null;
  const repoFullName =
    typeof payload.repository?.full_name === "string"
      ? payload.repository.full_name
      : null;
  const run = payload.workflow_run;
  const branch = typeof run?.head_branch === "string" ? run.head_branch : null;
  const sha = typeof run?.head_sha === "string" ? run.head_sha : null;
  const runUrl = typeof run?.html_url === "string" ? run.html_url : null;
  if (
    !action ||
    !installationId ||
    !repoFullName ||
    !branch ||
    !sha ||
    !runUrl
  ) {
    return null;
  }
  return {
    action,
    installationId,
    repoFullName,
    branch,
    sha,
    runUrl,
    status: typeof run?.status === "string" ? run.status : null,
    conclusion: typeof run?.conclusion === "string" ? run.conclusion : null,
  };
}

const TERMINAL_FAILURE_CONCLUSIONS = new Set([
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "startup_failure",
]);

export const workflowRunHandler = {
  eventType: "workflow_run",
  name: "workflow-run-status",
  async handle(row: GithubWebhookEventRow): Promise<void> {
    const parsed = extract(row);
    if (!parsed) return;
    const services = await servicesRepository.findByRepoForPush(
      parsed.installationId,
      parsed.repoFullName,
      parsed.branch,
    );
    for (const service of services) {
      const deploy = await serviceDeploysRepository.findInFlightByCommit(
        service.id,
        parsed.sha,
      );
      if (!deploy) continue;
      if (
        parsed.action === "completed" &&
        parsed.conclusion &&
        TERMINAL_FAILURE_CONCLUSIONS.has(parsed.conclusion)
      ) {
        const updated = await serviceDeploysRepository.updateStatusUnscoped(
          deploy.id,
          {
            status: DEPLOY_STATUS.FAILED,
            statusMessage: `build ${parsed.conclusion}: ${parsed.runUrl}`,
          },
        );
        if (updated)
          void githubStatusService.reportTransition(service, updated);
      } else {
        await serviceDeploysRepository.updateStatusUnscoped(deploy.id, {
          statusMessage: `build ${parsed.status ?? parsed.action}: ${parsed.runUrl}`,
        });
      }
    }
  },
};
