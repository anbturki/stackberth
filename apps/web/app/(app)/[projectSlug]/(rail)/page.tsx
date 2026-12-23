import type {
  BuildJob,
  Environment,
  ManagedService,
  Service,
  ServiceDeploy,
} from "@aliturki/stackberth-common/schemas";
import { Boxes } from "lucide-react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/page/empty-state";
import { BuildDetailView } from "@/features/builds";
import { NewResourceView, ResourceDetailView } from "@/features/resources";
import {
  DeployDetailView,
  type EnrichedService,
  NewImageServiceView,
  NewServiceView,
  ServiceDetailView,
} from "@/features/services";
import {
  getProjectBySlug,
  getService,
  listManagedServices,
  listServiceBuilds,
  listServiceDeploys,
  listServices,
} from "@/lib/api-client";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function renderAppDetail(
  serviceId: string,
  projectSlug: string,
  environments: Environment[],
  reqHeaders: Awaited<ReturnType<typeof headers>>,
) {
  const serviceRes = await getService(serviceId, { headers: reqHeaders });
  if (serviceRes.error || !serviceRes.data || !("id" in serviceRes.data)) {
    notFound();
  }
  const service = serviceRes.data as unknown as EnrichedService;
  const [buildsRes, deploysRes] = await Promise.all([
    listServiceBuilds(service.id, { headers: reqHeaders }),
    listServiceDeploys(service.id, { headers: reqHeaders }),
  ]);
  const initialBuilds = (buildsRes.data && Array.isArray(buildsRes.data)
    ? buildsRes.data
    : []) as unknown as BuildJob[];
  const initialDeploys = (deploysRes.data && Array.isArray(deploysRes.data)
    ? deploysRes.data
    : []) as unknown as ServiceDeploy[];
  return (
    <ServiceDetailView
      project={{ slug: projectSlug }}
      service={service}
      initialBuilds={initialBuilds}
      initialDeploys={initialDeploys}
      environments={environments}
    />
  );
}

// Flat `/<projectSlug>` route. Query strings select sub-views so deep
// links (a specific service, a specific build) stay bookmarkable without
// growing the URL past two segments.
//
//   ?new=service                  -> new-service form
//   ?new=resource                 -> new-resource form
//   ?service=<slug>               -> service detail (full page)
//   ?service=<slug>&build=<id>    -> build detail
//   ?resource=<slug>              -> resource detail
//   (none)                        -> project overview
export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: SearchParams;
}) {
  const reqHeaders = await headers();
  const { projectSlug } = await params;
  const sp = await searchParams;

  const projectRes = await getProjectBySlug(projectSlug, {
    headers: reqHeaders,
  });
  if (projectRes.error || !projectRes.data || !("project" in projectRes.data))
    notFound();
  const { project, environments } = projectRes.data;
  const projectEnvironments = (environments ?? []) as Environment[];

  if (sp.new === "service") {
    return <NewServiceView project={project} reqHeaders={reqHeaders} />;
  }

  if (sp.new === "image") {
    return <NewImageServiceView project={project} />;
  }

  if (sp.new === "resource") {
    const kindParam = typeof sp.kind === "string" ? sp.kind : undefined;
    return <NewResourceView project={project} kindParam={kindParam} />;
  }

  const resourceSlugParam =
    typeof sp.resource === "string" ? sp.resource : null;
  if (resourceSlugParam) {
    const resourcesRes = await listManagedServices(
      { projectId: project.id },
      { headers: reqHeaders },
    );
    const all = (Array.isArray(resourcesRes.data)
      ? resourcesRes.data
      : []) as unknown as ManagedService[];
    const resource = all.find((r) => r.slug === resourceSlugParam);
    if (!resource) notFound();
    return (
      <ResourceDetailView
        resource={resource}
        back={{ href: `/${project.slug}`, label: `Back to ${project.slug}` }}
      />
    );
  }

  const serviceSlugParam = typeof sp.service === "string" ? sp.service : null;
  const buildId = typeof sp.build === "string" ? sp.build : null;
  const deployId = typeof sp.deploy === "string" ? sp.deploy : null;

  // Deployment detail for a buildless deploy (image / redeploy) - the
  // equivalent of the build-detail page for source-built services.
  if (serviceSlugParam && deployId) {
    const listRes = await listServices(
      { projectId: project.id, slug: serviceSlugParam },
      { headers: reqHeaders },
    );
    const stub = Array.isArray(listRes.data) ? listRes.data[0] : null;
    if (!stub) notFound();
    return (
      <DeployDetailView
        projectSlug={project.slug}
        serviceSlug={serviceSlugParam}
        serviceId={stub.id}
        deployId={deployId}
        reqHeaders={reqHeaders}
      />
    );
  }

  // Build detail keeps its full-page treatment (deep-linkable log scroll).
  if (serviceSlugParam && buildId) {
    const listRes = await listServices(
      { projectId: project.id, slug: serviceSlugParam },
      { headers: reqHeaders },
    );
    const stub = Array.isArray(listRes.data) ? listRes.data[0] : null;
    if (!stub) notFound();
    return (
      <BuildDetailView
        projectSlug={project.slug}
        serviceSlug={serviceSlugParam}
        serviceId={stub.id}
        buildId={buildId}
        reqHeaders={reqHeaders}
      />
    );
  }

  if (serviceSlugParam) {
    const listRes = await listServices(
      { projectId: project.id, slug: serviceSlugParam },
      { headers: reqHeaders },
    );
    const stub = Array.isArray(listRes.data) ? listRes.data[0] : null;
    if (!stub) notFound();
    return renderAppDetail(
      stub.id,
      project.slug,
      projectEnvironments,
      reqHeaders,
    );
  }

  const servicesRes = await listServices(
    { projectId: project.id },
    { headers: reqHeaders },
  );
  const services = (servicesRes.data && Array.isArray(servicesRes.data)
    ? servicesRes.data
    : []) as unknown as Service[];

  // The Project is a hidden 1:1 container: the app is the page. Render the
  // primary service directly (the standalone project-overview grid was
  // removed in favor of the flat apps model).
  const [primary] = services;
  if (primary) {
    return renderAppDetail(
      primary.id,
      project.slug,
      projectEnvironments,
      reqHeaders,
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <EmptyState
        icon={Boxes}
        title="No app yet"
        description="Deploy a service to get started."
      />
    </div>
  );
}
