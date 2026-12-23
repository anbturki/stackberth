// Subscribes to PostgreSQL LISTEN `service_env_changed` and dispatches a
// follow-up action per the service's envChangeStrategy:
//
//   redeploy - re-emit the ArgoCD Application with refreshed env values
//              (fast: same image, new env map).
//   rebuild  - enqueue a build_job at the current branch HEAD (slow:
//              new image, build-scope vars baked in).
//   manual   - no-op (UI surfaces a "deploy to apply" hint).
//
// Event-driven only: no periodic poll loop here.

import {
  DEPLOY_TRIGGER,
  type OrgId,
  SERVICE_ENV_CHANGE_STRATEGY,
} from "@aliturki/stackberth-common/schemas";
import { github } from "@aliturki/stackberth-core/clients";
import {
  getPostgresClient,
  SERVICE_ENV_NOTIFY_CHANNEL,
  servicesRepository,
} from "@aliturki/stackberth-db";
import { splitRepoFullName } from "../lib/repo-full-name";
import { buildOrchestratorService } from "./build-orchestrator.service";
import { serviceDeployService } from "./service-deploy.service";

let listenerStarted = false;

export function startServiceEnvListener(): void {
  if (listenerStarted) return;
  listenerStarted = true;

  const sql = getPostgresClient();
  void sql.listen(SERVICE_ENV_NOTIFY_CHANNEL, (serviceId: string) => {
    handleNotify(serviceId).catch((err: unknown) =>
      console.error(
        "[service-env-listener] notify handler failed",
        { serviceId },
        err instanceof Error ? err.message : err,
      ),
    );
  });
}

async function handleNotify(serviceId: string): Promise<void> {
  if (!serviceId) return;

  // Notify payload carries no org context. The service row gives us the
  // owning org; tcross-org safety is already enforced at write time
  // (serviceEnvVarsRepository.applyBatch validates org ownership).
  const service = await servicesRepository.findAnyById(serviceId);
  if (!service) {
    console.warn("[service-env-listener] service not found", { serviceId });
    return;
  }
  if (service.deletedAt) return; // archived services don't deploy

  const orgId = service.organizationId as OrgId;
  const strategy = service.envChangeStrategy;

  if (strategy === SERVICE_ENV_CHANGE_STRATEGY.MANUAL) {
    console.info("[service-env-listener] strategy=manual; skipping", {
      serviceId,
    });
    return;
  }

  if (strategy === SERVICE_ENV_CHANGE_STRATEGY.REBUILD) {
    if (!service.repoFullName || !service.installationId) {
      console.warn(
        "[service-env-listener] rebuild skipped: service missing repo",
        { serviceId },
      );
      return;
    }
    const [owner, repo] = splitRepoFullName(service.repoFullName);
    const commitSha = await github.getBranchHeadSha(
      service.installationId,
      owner,
      repo,
      service.defaultBranch,
    );
    await buildOrchestratorService.enqueue(orgId, service.id, {
      commitSha,
      commitMessage: null,
      commitAuthorLogin: null,
      branch: service.defaultBranch,
      triggeredBy: DEPLOY_TRIGGER.ENV_CHANGE,
    });
    return;
  }

  // Default: redeploy - same imageRef, refreshed env values.
  if (!service.imageRef) {
    console.info("[service-env-listener] redeploy skipped: no imageRef yet", {
      serviceId,
    });
    return;
  }
  try {
    await serviceDeployService.create(orgId, service.id, {
      triggeredBy: DEPLOY_TRIGGER.ENV_CHANGE,
    });
  } catch (err) {
    console.error(
      "[service-env-listener] redeploy failed",
      { serviceId },
      err instanceof Error ? err.message : err,
    );
  }
}
