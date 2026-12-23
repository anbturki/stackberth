import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ProjectRail } from "@/components/layout/project-rail";
import { getProjectBySlug } from "@/lib/api-client";

export default async function ProjectRailLayout({
  children,
  params,
}: {
  children: ReactNode;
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
  const project = projectRes.data.project;
  return (
    <div className="min-h-0 flex-1 px-6">
      <div className="mx-auto flex h-full w-full max-w-5xl gap-6">
        <ProjectRail
          projectSlug={project.slug}
          projectName={project.displayName}
        />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
