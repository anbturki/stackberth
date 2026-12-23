import {
  BUILD_JOB_STATUS,
  type DeployServiceInput,
  type DeployTrigger,
  type OrgId,
  SERVICE_BUILDER,
  SOURCE_KIND,
} from "@aliturki/stackberth-common/schemas";
import { github } from "@aliturki/stackberth-core/clients";
import {
  type BuildJobRow,
  buildJobsRepository,
  type ServiceRow,
  servicesRepository,
} from "@aliturki/stackberth-db";
import { ConflictError, NotFoundError } from "../lib/errors";
import { splitRepoFullName } from "../lib/repo-full-name";
import { buildOrchestratorService } from "./build-orchestrator.service";
import { serviceService } from "./service.service";
import { serviceDeployService } from "./service-deploy.service";

// Trigger + redeploy encapsulate the "how does this service ship" decision
// (image = synthesize manifests directly, upload = swap archive then build,
// git = resolve branch HEAD then build) so the HTTP route and the MCP tool
// share one code path. buildJob is null when no build_job is created (image /
// redeploy synthesize directly; deploy progress lives on the service_deploy row).
export const serviceDeployOrchestrator = {
  async trigger(
    orgId: OrgId,
    serviceId: string,
    input: DeployServiceInput,
  ): Promise<{ buildJob: BuildJobRow | null }> {
    const service = await serviceService.getById(orgId, serviceId);

    if (service.builder === SERVICE_BUILDER.IMAGE) {
      if (!service.imageRef) {
        throw new ConflictError(
          "Image service has no imageRef configured",
          "service.no_image_ref",
        );
      }
      await serviceDeployService.create(orgId, service.id, {
        triggeredBy: input.triggeredBy,
      });
      return { buildJob: null };
    }

    if (service.sourceKind === SOURCE_KIND.UPLOAD) {
      if (input.archiveKey) {
        await serviceService.replaceUploadArchive(
          orgId,
          service.id,
          input.archiveKey,
        );
      }
      const row = await buildOrchestratorService.enqueue(orgId, service.id, {
        triggeredBy: input.triggeredBy,
      });
      return { buildJob: row };
    }

    if (!service.repoFullName || !service.installationId) {
      throw new ConflictError(
        "Service is not connected to a repository",
        "service.no_repo",
      );
    }
    const branch = service.defaultBranch;
    const commitSha =
      input.commitSha ??
      (await github.getBranchHeadSha(
        service.installationId,
        ...splitRepoFullName(service.repoFullName),
        branch,
      ));
    const row = await buildOrchestratorService.enqueue(orgId, service.id, {
      commitSha,
      commitMessage: input.commitMessage ?? null,
      commitAuthorLogin: input.commitAuthorLogin ?? null,
      branch,
      triggeredBy: input.triggeredBy,
    });
    return { buildJob: row };
  },

  async redeploy(
    orgId: OrgId,
    serviceId: string,
    input: DeployServiceInput,
  ): Promise<{ buildJob: BuildJobRow | null }> {
    const service = await serviceService.getById(orgId, serviceId);
    if (!service.imageRef) {
      throw new ConflictError(
        "Service has no built image yet; trigger Deploy first to build",
        "service.no_image_ref",
      );
    }
    await serviceDeployService.create(orgId, service.id, {
      triggeredBy: input.triggeredBy,
    });
    return { buildJob: null };
  },

  // Roll back to a prior successful build's image: point service.imageRef at it
  // and re-apply manifests via the redeploy path (no rebuild). buildId picks an
  // explicit build; omitted, it targets the most recent successful build whose
  // image differs from what is currently live (i.e. the one before it).
  async rollback(
    orgId: OrgId,
    serviceId: string,
    input: { buildId?: string; triggeredBy: DeployTrigger },
  ): Promise<{
    rolledBackTo: {
      buildId: string;
      imageRef: string;
      commitSha: string | null;
    };
  }> {
    const service = await serviceService.getById(orgId, serviceId);
    const target = await resolveRollbackBuild(orgId, service, input.buildId);
    await servicesRepository.setImageRef(service.id, target.imageRef);
    await serviceDeployService.create(orgId, service.id, {
      triggeredBy: input.triggeredBy,
    });
    return {
      rolledBackTo: {
        buildId: target.id,
        imageRef: target.imageRef,
        commitSha: target.commitSha,
      },
    };
  },
};

// A rollback target: a successful build of this service that produced an image.
async function resolveRollbackBuild(
  orgId: OrgId,
  service: ServiceRow,
  buildId: string | undefined,
): Promise<{ id: string; imageRef: string; commitSha: string | null }> {
  const builds = await buildJobsRepository.listByService(service.id, orgId, {
    limit: 50,
  });
  const usable = builds.filter(
    (b): b is BuildJobRow & { imageRef: string } =>
      b.status === BUILD_JOB_STATUS.SUCCEEDED && b.imageRef != null,
  );
  if (buildId) {
    const chosen = usable.find((b) => b.id === buildId);
    if (!chosen) {
      throw new NotFoundError(
        "No successful build with that id and a built image",
      );
    }
    return {
      id: chosen.id,
      imageRef: chosen.imageRef,
      commitSha: chosen.commitSha,
    };
  }
  // listByService is most-recent-first, so the first build whose image differs
  // from the live one is the previous release.
  const previous = usable.find((b) => b.imageRef !== service.imageRef);
  if (!previous) {
    throw new ConflictError(
      "No previous successful build to roll back to",
      "service.no_rollback_target",
    );
  }
  return {
    id: previous.id,
    imageRef: previous.imageRef,
    commitSha: previous.commitSha,
  };
}
