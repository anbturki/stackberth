import type { Service } from "@aliturki/stackberth-common/schemas";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { SourceView } from "@/features/source";
import { getProjectBySlug, listServices } from "@/lib/api-client";

export default async function ProjectSourcePage({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}) {
  const reqHeaders = await headers();
  const { projectSlug } = await params;

  const projectRes = await getProjectBySlug(projectSlug, {
    headers: reqHeaders,
  });
  if (projectRes.error || !projectRes.data || !("project" in projectRes.data)) {
    notFound();
  }
  const { project } = projectRes.data;

  const servicesRes = await listServices(
    { projectId: project.id },
    { headers: reqHeaders },
  );
  const services = (servicesRes.data && Array.isArray(servicesRes.data)
    ? servicesRes.data
    : []) as unknown as Service[];
  const [primary] = services;
  if (!primary) notFound();

  return (
    <SourceView
      serviceId={primary.id}
      serviceName={primary.displayName}
      repoFullName={primary.repoFullName}
      defaultBranch={primary.defaultBranch}
      projectSlug={project.slug}
    />
  );
}
