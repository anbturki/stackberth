import type { Environment } from "@aliturki/stackberth-common/schemas";
import { KeyRound } from "lucide-react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page/page-header";
import { getProjectBySlug, listProjectEnvironments } from "@/lib/api-client";
import { VariablesTabs } from "./variables-tabs";

export default async function VariablesPage({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;
  const reqHeaders = await headers();

  const projectRes = await getProjectBySlug(projectSlug, {
    headers: reqHeaders,
  });
  if (projectRes.error || !projectRes.data || !("project" in projectRes.data)) {
    notFound();
  }
  const project = projectRes.data.project;

  const envRes = await listProjectEnvironments(project.id, {
    headers: reqHeaders,
  });
  const environments: Environment[] = Array.isArray(envRes.data)
    ? envRes.data
    : [];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        icon={KeyRound}
        title="Variables"
        description="Project-scope variables apply to every environment and service. Environment-scope variables apply to all services in one environment. Service-scope variables are set on the service detail page and win over both."
      />
      <VariablesTabs projectId={project.id} environments={environments} />
    </div>
  );
}
