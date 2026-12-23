import { ArrowLeft, Rocket } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/page/page-header";
import { listGithubInstallations } from "@/lib/api-client";
import { CreateServiceForm } from "./create-service-form";

export async function NewServiceView({
  project,
  reqHeaders,
}: {
  project: { id: string; slug: string };
  reqHeaders: Headers;
}) {
  const installsRes = await listGithubInstallations({ headers: reqHeaders });
  const installs = Array.isArray(installsRes.data) ? installsRes.data : [];
  const activeInstall = installs.find((r) => r.status === "ok");
  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <Link
        href={`/${project.slug}`}
        className="text-muted-foreground hover:text-foreground hover:bg-accent -ml-1 inline-flex w-fit items-center gap-1 rounded-sm px-1.5 py-1 text-[11px] transition-colors"
      >
        <ArrowLeft className="h-3 w-3" />
        Back to {project.slug}
      </Link>
      <PageHeader
        icon={Rocket}
        title="New service"
        description={`Connect a repo and configure how it builds and runs in ${project.slug}.`}
      />
      <div className="bg-card rounded-lg border p-5">
        <CreateServiceForm
          projectId={project.id}
          projectSlug={project.slug}
          installationId={activeInstall?.id ?? null}
          installationAccount={activeInstall?.account ?? null}
        />
      </div>
    </div>
  );
}
