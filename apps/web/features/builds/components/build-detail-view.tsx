import {
  type BuildJob,
  type BuildStep,
  NETWORK_SCOPES,
} from "@aliturki/stackberth-common/schemas";
import { notFound } from "next/navigation";
import type { EnrichedService } from "@/features/services";
import { getBuild, getService, listBuildSteps } from "@/lib/api-client";
import { DeployView } from "./deploy/deploy-view";

export async function BuildDetailView({
  projectSlug,
  serviceSlug,
  serviceId,
  buildId,
  reqHeaders,
}: {
  projectSlug: string;
  serviceSlug: string;
  serviceId: string;
  buildId: string;
  reqHeaders: Headers;
}) {
  const [buildRes, stepsRes, serviceRes] = await Promise.all([
    getBuild(buildId, { headers: reqHeaders }),
    listBuildSteps(buildId, { headers: reqHeaders }),
    getService(serviceId, { headers: reqHeaders }),
  ]);
  if (buildRes.error || !buildRes.data || !("id" in buildRes.data)) notFound();
  const build = buildRes.data as unknown as BuildJob;
  // The buildId came from the query string; reject a build that belongs to
  // a different service rather than leak across services.
  if (build.serviceId !== serviceId) notFound();
  const steps = (stepsRes.data && Array.isArray(stepsRes.data)
    ? stepsRes.data
    : []) as unknown as BuildStep[];
  const service =
    serviceRes.data && "id" in serviceRes.data
      ? (serviceRes.data as unknown as EnrichedService)
      : null;

  return (
    <DeployView
      projectSlug={projectSlug}
      serviceSlug={serviceSlug}
      hostname={service?.hostname ?? null}
      isPublic={service?.networkScope === NETWORK_SCOPES.PUBLIC}
      build={build}
      steps={steps}
    />
  );
}
