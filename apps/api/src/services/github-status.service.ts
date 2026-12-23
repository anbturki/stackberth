// Reports serviceDeploy lifecycle back to GitHub via Commit Status +
// Deployments API. Best-effort: GitHub API errors are logged and never
// block a deploy. Callers fire-and-forget.
//
// Two seams call this:
// 1. serviceDeployService.create -> reportCreated (creates the
//    Deployment object + initial pending Commit Status).
// 2. The status reconcile path + workflow_run handler -> reportTransition
//    (appends DeploymentStatus + overwrites Commit Status).

import { config } from "@aliturki/stackberth-common/config";
import { PLATFORM_CONSOLE_HOST } from "@aliturki/stackberth-common/constants";
import { github } from "@aliturki/stackberth-core/clients";
import {
  type ServiceDeployRow,
  type ServiceRow,
  serviceDeploysRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";

type CommitStatusState = github.CommitStatusState;
type DeploymentStatusState = github.DeploymentStatusState;
type DeployStatus = ServiceDeployRow["status"];

// Status mapping in one place so the two APIs stay in lockstep.
// Pre-build phases stay "pending" / "queued"; running build is
// "in_progress"; terminal states map directly.
const STATUS_MAP: Record<
  DeployStatus,
  { commit: CommitStatusState; deployment: DeploymentStatusState }
> = {
  pending: { commit: "pending", deployment: "queued" },
  syncing: { commit: "pending", deployment: "in_progress" },
  healthy: { commit: "success", deployment: "success" },
  degraded: { commit: "failure", deployment: "failure" },
  failed: { commit: "error", deployment: "error" },
  superseded: { commit: "error", deployment: "inactive" },
};

function canReport(
  service: ServiceRow,
  deploy: ServiceDeployRow,
): deploy is ServiceDeployRow & { commitSha: string } {
  return Boolean(
    service.repoFullName &&
      service.installationId &&
      deploy.commitSha &&
      deploy.commitSha.length >= 7,
  );
}

function consoleUrl(deployId: string): string {
  // The console proxies /api/* but the deploy detail lives on the web
  // app; pick the host from config so dev / prod each get the right one.
  const base =
    config.STACKBERTH_PUBLIC_ORIGIN ?? `https://${PLATFORM_CONSOLE_HOST}`;
  return `${base}/deploys/${deployId}`;
}

export const githubStatusService = {
  async reportCreated(
    service: ServiceRow,
    deploy: ServiceDeployRow,
  ): Promise<void> {
    if (!canReport(service, deploy)) return;
    // installationId narrowing: canReport returned true.
    const installationId = service.installationId as number;
    const repoFullName = service.repoFullName as string;
    const sha = deploy.commitSha as string;
    try {
      const { deploymentId } = await github.createDeployment(
        installationId,
        repoFullName,
        sha,
        {
          environment: `production-${service.slug}`,
          description: `Stackberth deploy ${deploy.id}`,
        },
      );
      await serviceDeploysRepository.setGithubDeploymentId(
        deploy.id,
        String(deploymentId),
      );
      await Promise.all([
        github.createCommitStatus(installationId, repoFullName, sha, {
          state: "pending",
          targetUrl: consoleUrl(deploy.id),
          description: "Stackberth deploy queued",
        }),
        github.createDeploymentStatus(
          installationId,
          repoFullName,
          deploymentId,
          {
            state: "queued",
            logUrl: consoleUrl(deploy.id),
            description: "queued",
          },
        ),
      ]);
    } catch (err) {
      logError("reportCreated", deploy.id, err);
    }
  },

  async reportTransition(
    service: ServiceRow,
    deploy: ServiceDeployRow,
    options: { environmentUrl?: string } = {},
  ): Promise<void> {
    if (!canReport(service, deploy)) return;
    const installationId = service.installationId as number;
    const repoFullName = service.repoFullName as string;
    const sha = deploy.commitSha as string;
    const mapping = STATUS_MAP[deploy.status as DeployStatus];
    if (!mapping) return;
    try {
      await github.createCommitStatus(installationId, repoFullName, sha, {
        state: mapping.commit,
        targetUrl: consoleUrl(deploy.id),
        description: `Stackberth deploy ${deploy.status}`,
      });
      const deploymentId = deploy.githubDeploymentId
        ? Number(deploy.githubDeploymentId)
        : null;
      if (deploymentId && Number.isFinite(deploymentId)) {
        await github.createDeploymentStatus(
          installationId,
          repoFullName,
          deploymentId,
          {
            state: mapping.deployment,
            logUrl: consoleUrl(deploy.id),
            environmentUrl: options.environmentUrl,
            description: deploy.statusMessage ?? deploy.status,
          },
        );
      }
    } catch (err) {
      logError("reportTransition", deploy.id, err);
    }
  },
};

function logError(stage: string, deployId: string, err: unknown): void {
  const message = errorMessage(err);
  console.warn(
    `[github-status] ${stage} failed for deploy ${deployId}: ${message}`,
  );
}
