import { ArrowLeft, Container } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/page/page-header";
import { CreateImageServiceForm } from "./create-image-service-form";

export function NewImageServiceView({
  project,
}: {
  project: { id: string; slug: string };
}) {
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
        icon={Container}
        title="Deploy from image"
        description={`Point at a prebuilt OCI image (e.g. ghcr.io/owner/repo:tag). Skips the managed build pipeline.`}
      />
      <div className="bg-card rounded-lg border p-5">
        <CreateImageServiceForm
          projectId={project.id}
          projectSlug={project.slug}
        />
      </div>
    </div>
  );
}
