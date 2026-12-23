import {
  NETWORK_SCOPES,
  type ServiceDeploy,
} from "@aliturki/stackberth-common/schemas";
import { notFound } from "next/navigation";
import { getService, getServiceDeploy } from "@/lib/api-client";
import type { EnrichedService } from "../types";
import { DeployDetail } from "./deploy-detail";

export async function DeployDetailView({
  projectSlug,
  serviceSlug,
  serviceId,
  deployId,
  reqHeaders,
}: {
  projectSlug: string;
  serviceSlug: string;
  serviceId: string;
  deployId: string;
  reqHeaders: Headers;
}) {
  const [deployRes, serviceRes] = await Promise.all([
    getServiceDeploy(serviceId, deployId, { headers: reqHeaders }),
    getService(serviceId, { headers: reqHeaders }),
  ]);
  if (deployRes.error || !deployRes.data || !("id" in deployRes.data)) {
    notFound();
  }
  const deploy = deployRes.data as unknown as ServiceDeploy;
  const service =
    serviceRes.data && "id" in serviceRes.data
      ? (serviceRes.data as unknown as EnrichedService)
      : null;

  return (
    <DeployDetail
      projectSlug={projectSlug}
      serviceSlug={serviceSlug}
      serviceId={serviceId}
      initialDeploy={deploy}
      hostname={service?.hostname ?? null}
      isPublic={service?.networkScope === NETWORK_SCOPES.PUBLIC}
    />
  );
}
