import {
  MANAGED_SERVICE_KIND,
  type ProviderCredential,
} from "@aliturki/stackberth-common/schemas";
import { ArrowLeft, Database } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/page/page-header";
import { CreateResourceForm } from "./create-resource-form";

// Top-level "New database" flow: a managed Postgres that is its own service,
// not nested under an app. CreateResourceForm in standalone mode creates the
// hidden project and lands on /databases/<id>. Postgres-only for now.
export function NewDatabaseView() {
  const cloudflareCredentials: ProviderCredential[] = [];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <Link
        href="/databases"
        className="text-muted-foreground hover:text-foreground hover:bg-accent -ml-1 inline-flex w-fit items-center gap-1 rounded-sm px-1.5 py-1 text-[11px] transition-colors"
      >
        <ArrowLeft className="h-3 w-3" />
        All databases
      </Link>
      <PageHeader
        icon={Database}
        title="New database"
        description="Provision a managed PostgreSQL database as a standalone service."
      />
      <div className="bg-card rounded-lg border p-5">
        <CreateResourceForm
          projectId=""
          projectSlug=""
          cloudflareCredentials={cloudflareCredentials}
          initialKind={MANAGED_SERVICE_KIND.POSTGRES}
          standalone
        />
      </div>
    </div>
  );
}
