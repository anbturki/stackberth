// Build pipeline glue. Two responsibilities:
//
// 1. Issue per-service deploy tokens that the tenant's GHA workflow uses
//    to authenticate to the build-callback. The plaintext is returned
//    exactly once; the DB only ever sees its sha256.
//
// 2. Accept the build-callback from the tenant's workflow: validates the
//    Bearer token, updates service.imageRef, and triggers a new deploy
//    with triggeredBy="push". The deploy itself is delegated to the
//    existing serviceDeployService so the ArgoCD emission path stays
//    centralized.

import {
  type BuildCallbackInput,
  DEPLOY_STATUS,
  DEPLOY_TRIGGER,
  type IssueDeployTokenResponse,
  type OrgId,
} from "@aliturki/stackberth-common/schemas";
import {
  serviceDeploysRepository,
  serviceDeployTokensRepository,
  servicesRepository,
} from "@aliturki/stackberth-db";
import { hashDeployToken } from "../lib/deploy-token";
import { ConflictError, NotFoundError, UnauthorizedError } from "../lib/errors";
import { serviceDeployService } from "./service-deploy.service";

export const serviceBuildService = {
  // Issue a new token, revoking any prior active token for the service.
  // Returns the plaintext exactly once; caller is responsible for
  // surfacing it (the route returns it, the wizard would store it in the
  // tenant repo's Actions secrets).
  async issueDeployToken(
    orgId: OrgId,
    serviceId: string,
  ): Promise<IssueDeployTokenResponse> {
    const service = await servicesRepository.getById(serviceId, orgId);
    if (!service) throw new NotFoundError("Service");
    if (service.deletedAt) {
      throw new ConflictError(
        "Service is archived; unarchive before issuing tokens",
        "service.archived",
      );
    }

    const { generateDeployToken } = await import("../lib/deploy-token");
    const { plaintext, hash } = generateDeployToken();

    await serviceDeployTokensRepository.revokeAllActive(serviceId, orgId);
    const row = await serviceDeployTokensRepository.create({
      organizationId: orgId,
      serviceId,
      tokenHash: hash,
    });

    return {
      id: row.id,
      token: plaintext,
      createdAt: row.createdAt.toISOString(),
    };
  },

  // Auth+act path called by the build-callback route. Single function so
  // the route stays a thin handler. Throws UnauthorizedError when no
  // active token matches; the route maps that to 401 without revealing
  // which side (token or serviceId) was wrong.
  async acceptBuildCallback(
    serviceId: string,
    bearerToken: string,
    input: BuildCallbackInput,
  ) {
    const hash = hashDeployToken(bearerToken);
    const token = await serviceDeployTokensRepository.findActiveByHash(
      hash,
      serviceId,
    );
    if (!token) throw new UnauthorizedError("invalid deploy token");

    const orgId = token.organizationId as OrgId;
    const service = await servicesRepository.getById(serviceId, orgId);
    if (!service) throw new NotFoundError("Service");

    // Idempotency: if a deploy for this (service, commitSha) is already
    // in-flight (pending|syncing) we skip creating a duplicate. Scoped to
    // the service so it is independent of the deploy target.
    const existing = await serviceDeploysRepository.listForService(
      serviceId,
      orgId,
    );
    const inflight = existing.find(
      (d) =>
        d.commitSha === input.commitSha &&
        (d.status === DEPLOY_STATUS.PENDING ||
          d.status === DEPLOY_STATUS.SYNCING),
    );

    await servicesRepository.setImageRef(serviceId, input.imageRef);
    await serviceDeployTokensRepository.touchLastUsed(token.id);

    if (inflight) {
      return { deployId: inflight.id, alreadyInFlight: true };
    }

    const row = await serviceDeployService.create(orgId, serviceId, {
      commitSha: input.commitSha,
      commitMessage: input.commitMessage,
      commitAuthorLogin: input.commitAuthorLogin,
      triggeredBy: DEPLOY_TRIGGER.PUSH,
    });
    return { deployId: row.id, alreadyInFlight: false };
  },
};
