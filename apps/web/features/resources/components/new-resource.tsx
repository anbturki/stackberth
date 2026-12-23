import {
  MANAGED_SERVICE_KIND,
  type ManagedServiceKind,
  type ProviderCredential,
} from "@aliturki/stackberth-common/schemas";
import { ArrowLeft, Database } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/page/page-header";
import { RESOURCE_KIND_META } from "@/lib/resource-kinds";
import { CreateResourceForm } from "./create-resource-form";

const KIND_VALUES: readonly ManagedServiceKind[] = [
  MANAGED_SERVICE_KIND.POSTGRES,
  MANAGED_SERVICE_KIND.REDIS,
  MANAGED_SERVICE_KIND.OBJECT_STORE,
] as const;

function parseKindParam(
  value: string | undefined,
): ManagedServiceKind | undefined {
  if (!value) return undefined;
  return KIND_VALUES.find((k) => k === value);
}

export async function NewResourceView({
  project,
  kindParam,
}: {
  project: { id: string; slug: string };
  // From `?kind=postgres` in the URL: when present, locks the form to that
  // kind and hides the in-form kind selector.
  kindParam: string | undefined;
}) {
  const initialKind = parseKindParam(kindParam);
  const cloudflareCredentials: ProviderCredential[] = [];

  const meta = initialKind ? RESOURCE_KIND_META[initialKind] : null;
  const title = meta ? `New ${meta.label}` : "New resource";
  const description = meta
    ? meta.description
    : "Provision a database, cache, or object storage; connection details inject automatically.";
  const Icon = meta?.icon ?? Database;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <Link
        href={`/${project.slug}`}
        className="text-muted-foreground hover:text-foreground hover:bg-accent -ml-1 inline-flex w-fit items-center gap-1 rounded-sm px-1.5 py-1 text-[11px] transition-colors"
      >
        <ArrowLeft className="h-3 w-3" />
        Back to {project.slug}
      </Link>
      <PageHeader icon={Icon} title={title} description={description} />
      <div className="bg-card rounded-lg border p-5">
        <CreateResourceForm
          projectId={project.id}
          projectSlug={project.slug}
          cloudflareCredentials={cloudflareCredentials}
          initialKind={initialKind}
        />
      </div>
    </div>
  );
}
